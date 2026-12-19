import { db } from "./db";
import { env } from "./env";
import { fetchWithRetry } from "./resilience";
import type { NotificationRow } from "./types";

/**
 * One durable notification log and one real outbound channel.
 *
 * A notification is always written first (the in-app inbox). Delivery is a
 * separate, idempotent step: rows stay `pending` until a page or action flushes
 * them, then become `sent`, `skipped` (no channel configured) or `failed`.
 * Bodies never carry health values; the link is where the detail lives.
 */

export type NotificationKind =
  | "grant"
  | "revoke"
  | "expiry"
  | "renewal"
  | "message"
  | "view"
  | "appointment"
  | "invite";

export type NotifyInput = {
  userId: number;
  kind: NotificationKind;
  title: string;
  body: string;
  link?: string | null;
  dedupeKey?: string | null;
};

export type DeliveryResult = "sent" | "skipped" | "failed" | "not_found";

export function hasEmailProvider(): boolean {
  return Boolean(env.resendApiKey && env.notifyFrom);
}

/** Direct transactional email (password reset, staff invite) through Resend. */
export async function sendEmail(input: { to: string; subject: string; text: string }): Promise<{ ok: boolean; error?: string }> {
  if (!hasEmailProvider()) return { ok: false, error: "No email provider configured" };
  try {
    const res = await fetchWithRetry(
      env.resendApiUrl,
      {
        method: "POST",
        headers: { authorization: `Bearer ${env.resendApiKey}`, "content-type": "application/json" },
        body: JSON.stringify({ from: env.notifyFrom, to: [input.to], subject: input.subject, text: input.text }),
      },
      { retries: 1, timeoutMs: 5000 }
    );
    return res.ok ? { ok: true } : { ok: false, error: `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "send failed" };
  }
}

const iso = (d = new Date()) => d.toISOString();

/** Insert one notification; a duplicate `dedupeKey` for the same user is ignored. */
export function queueNotification(input: NotifyInput): number | null {
  const r = db
    .prepare(
      `INSERT INTO notifications (user_id, kind, title, body, link, dedupe_key, created_at, delivery_status)
       VALUES (?,?,?,?,?,?,?,'pending')
       ON CONFLICT(user_id, dedupe_key) DO NOTHING`
    )
    .run(input.userId, input.kind, input.title, input.body, input.link ?? null, input.dedupeKey ?? null, iso());
  return r.changes ? Number(r.lastInsertRowid) : null;
}

function recipientEmail(userId: number): string | null {
  const row = db.prepare("SELECT email FROM users WHERE id = ?").get(userId) as { email: string } | undefined;
  return row?.email ?? null;
}

/** Attempt delivery of one queued notification. Never throws. */
export async function deliverNotification(id: number): Promise<DeliveryResult> {
  const row = db.prepare("SELECT * FROM notifications WHERE id = ?").get(id) as NotificationRow | undefined;
  if (!row) return "not_found";
  if (row.delivery_status !== "pending") return row.delivery_status as DeliveryResult;

  const provider = env.resendApiKey && env.notifyFrom ? "resend" : env.notifyWebhookUrl ? "webhook" : "none";
  if (provider === "none") {
    db.prepare("UPDATE notifications SET delivery_status='skipped', delivery_error=? WHERE id=?")
      .run("No RESEND_API_KEY/NOTIFY_FROM or NOTIFY_WEBHOOK_URL configured; in-app only", id);
    return "skipped";
  }

  const email = recipientEmail(row.user_id);
  if (!email) {
    db.prepare("UPDATE notifications SET delivery_status='failed', delivery_error=? WHERE id=?").run("No recipient email", id);
    return "failed";
  }
  const absolute = row.link ? `${env.appBaseUrl.replace(/\/$/, "")}${row.link}` : null;

  try {
    const res =
      provider === "resend"
        ? await fetchWithRetry(
            env.resendApiUrl,
            {
              method: "POST",
              headers: {
                authorization: `Bearer ${env.resendApiKey}`,
                "content-type": "application/json",
              },
              body: JSON.stringify({
                from: env.notifyFrom,
                to: [email],
                subject: `[ThyroCare] ${row.title}`,
                text: `${row.body}${absolute ? `\n\n${absolute}` : ""}`,
              }),
            },
            { retries: 1, timeoutMs: 5000 }
          )
        : await fetchWithRetry(
            env.notifyWebhookUrl as string,
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                event: "thyrocare.notification",
                at: row.created_at,
                to: email,
                kind: row.kind,
                title: row.title,
                body: row.body,
                link: absolute,
              }),
            },
            { retries: 1, timeoutMs: 2500 }
          );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    db.prepare("UPDATE notifications SET delivery_status='sent', delivered_at=? WHERE id=?").run(iso(), id);
    return "sent";
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    db.prepare("UPDATE notifications SET delivery_status='failed', delivery_error=? WHERE id=?").run(message.slice(0, 300), id);
    return "failed";
  }
}

/** Flush a bounded number of this user's pending rows. Safe to call on every page. */
export async function deliverPending(userId: number, limit = 5): Promise<void> {
  const rows = db
    .prepare("SELECT id FROM notifications WHERE user_id = ? AND delivery_status = 'pending' ORDER BY id LIMIT ?")
    .all(userId, limit) as { id: number }[];
  for (const r of rows) {
    try {
      await deliverNotification(r.id);
    } catch {
      // Leave the row pending; the next page load retries it.
    }
  }
}

/** Queue + deliver in one step, for writes that happen inside an action. */
export async function notifyNow(input: NotifyInput): Promise<DeliveryResult> {
  const id = queueNotification(input);
  if (!id) return "skipped";
  return deliverNotification(id);
}

export function recentNotifications(userId: number, limit = 5): NotificationRow[] {
  return db
    .prepare("SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT ?")
    .all(userId, limit) as NotificationRow[];
}

/** Paginated-by-limit activity ledger for the dedicated notification centre. */
export function notificationsForUser(
  userId: number,
  opts: { limit?: number; unreadOnly?: boolean; excludeKinds?: string[] } = {}
): NotificationRow[] {
  const limit = Math.max(1, Math.min(100, opts.limit ?? 60));
  const where = ["user_id = ?"];
  const params: (string | number)[] = [userId];
  if (opts.unreadOnly) where.push("read_at IS NULL");
  const excluded = [...new Set((opts.excludeKinds ?? []).filter(Boolean))];
  if (excluded.length) {
    where.push(`kind NOT IN (${excluded.map(() => "?").join(",")})`);
    params.push(...excluded);
  }
  return db
    .prepare(`SELECT * FROM notifications WHERE ${where.join(" AND ")} ORDER BY id DESC LIMIT ?`)
    .all(...params, limit) as NotificationRow[];
}

export function unreadNotificationCount(userId: number): number {
  return (
    db.prepare("SELECT count(*) AS c FROM notifications WHERE user_id = ? AND read_at IS NULL").get(userId) as { c: number }
  ).c;
}

/** Unread updates excluding message alerts, which are counted in the Messages view instead. */
export function unreadNonMessageNotificationCount(userId: number): number {
  return (
    db
      .prepare("SELECT count(*) AS c FROM notifications WHERE user_id = ? AND read_at IS NULL AND kind != 'message'")
      .get(userId) as { c: number }
  ).c;
}

/** Route an activity row to the place where the user can act on it. */
export function notificationHref(role: "patient" | "clinician", n: Pick<NotificationRow, "kind" | "link">): string {
  const link = n.link ?? "";
  if (role === "patient") {
    if (n.kind === "message") {
      const clinicianId = link.match(/[?&]clinician=(\d+)/)?.[1];
      return clinicianId ? `/care/messages?clinician=${clinicianId}` : "/care/messages";
    }
    if (["grant", "revoke", "expiry", "renewal", "view"].includes(n.kind)) return "/care/access";
    if (link.startsWith("/prepare/share")) return "/care/access";
    if (n.kind === "appointment" || link.startsWith("/prepare")) return "/prepare/visits";
    if (link.startsWith("/care")) return link;
    return "/care/updates";
  }
  if (link.startsWith("/clinician/patients/")) {
    if (!link.includes("tab=")) {
      if (n.kind === "message") return `${link}?tab=messages`;
      if (n.kind === "appointment") return `${link}?tab=visits`;
    }
    return link;
  }
  if (!link || link === "/clinician") return "/clinician";
  return link;
}

export function notificationKindLabel(kind: string): string {
  if (kind === "message") return "Message";
  if (kind === "grant" || kind === "revoke" || kind === "expiry" || kind === "renewal") return "Access";
  if (kind === "appointment") return "Visit";
  if (kind === "view") return "Record viewed";
  return "Update";
}

export function markNotificationsRead(userId: number, opts: { excludeKinds?: string[] } = {}): void {
  const excluded = [...new Set((opts.excludeKinds ?? []).filter(Boolean))];
  if (!excluded.length) {
    db.prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL").run(iso(), userId);
    return;
  }
  db.prepare(
    `UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND kind NOT IN (${excluded.map(() => "?").join(",")})`
  ).run(iso(), userId, ...excluded);
}

/** The latest delivery receipt for one grant, for the patient-facing ledger. */
export function grantNoticeFor(userId: number, grantId: number): NotificationRow | undefined {
  return db
    .prepare(
      `SELECT * FROM notifications WHERE user_id = ? AND (dedupe_key LIKE ? OR dedupe_key LIKE ?)
       ORDER BY id DESC LIMIT 1`
    )
    .get(userId, `grant-%:${grantId}`, `grant-%:${grantId}:%`) as NotificationRow | undefined;
}
