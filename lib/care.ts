import crypto from "node:crypto";
import { audit, db, tx } from "./db";
import { isGrantableClinician, sanitizeScope, type Scope } from "./access";
import { queueNotification } from "./notify";
import { publish } from "./events";
import type {
  AppointmentRow,
  GrantViewRow,
  PatientMessageRow,
  ShareGrantRow,
  ShareInviteRow,
} from "./types";

/** The care loop: invitations, grant lifecycle, views, messages and visits. */

const iso = (d = new Date()) => d.toISOString();
const DAY = 864e5;

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function normalizeCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function hashCode(code: string): string {
  return crypto.createHash("sha256").update(normalizeCode(code)).digest("hex");
}

function generateCode(): string {
  const bytes = crypto.randomBytes(8);
  let out = "";
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return out;
}

export type GrantStatus = "active" | "expired" | "revoked";

export function grantStatus(g: Pick<ShareGrantRow, "expires_at" | "revoked_at">, now = new Date()): GrantStatus {
  if (g.revoked_at) return "revoked";
  return g.expires_at > now.toISOString() ? "active" : "expired";
}

/** Whole days until expiry, rounded up; zero or negative once it has passed. */
export function daysUntil(expiresAt: string, now = new Date()): number {
  return Math.ceil((Date.parse(expiresAt) - now.getTime()) / DAY);
}

function scopeJson(scopes: Scope[]): string {
  return JSON.stringify({ scope: sanitizeScope(scopes) });
}

function nameOf(userId: number): string {
  return (db.prepare("SELECT display_name FROM users WHERE id = ?").get(userId) as { display_name: string } | undefined)?.display_name ?? "Someone";
}

/* ---------------------------------------------------------------- invitations */

export type CreateInviteInput = {
  createdBy: number;
  role: "patient" | "clinician";
  scopes: Scope[];
  days: number;
};

/** A short code is shown once; only its hash is stored. It lives for 48 hours. */
export function createInvite(input: CreateInviteInput): { id: number; code: string; expiresAt: string } {
  const scopes = sanitizeScope(input.scopes).filter((s) => !(input.role === "clinician" && s === "amend"));
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 48 * 3600_000).toISOString();
  const code = generateCode();
  const r = db
    .prepare(
      `INSERT INTO share_invites (code_hash, created_by, created_by_role, patient_id, clinician_id, scope_json, days, created_at, expires_at)
       VALUES (?,?,?,?,?,?,?,?,?)`
    )
    .run(
      hashCode(code),
      input.createdBy,
      input.role,
      input.role === "patient" ? input.createdBy : null,
      input.role === "clinician" ? input.createdBy : null,
      scopeJson(scopes),
      input.days,
      iso(now),
      expiresAt
    );
  audit(input.createdBy, input.role === "patient" ? input.createdBy : null, "invite.created", "share_invite", Number(r.lastInsertRowid), {
    days: input.days,
  });
  return { id: Number(r.lastInsertRowid), code, expiresAt };
}

export type OpenInvite = ShareInviteRow & { target_name: string | null };

/** Codes this person created that are still claimable. The code itself is not recoverable. */
export function openInvites(userId: number): OpenInvite[] {
  return db
    .prepare(
      `SELECT i.*, u.display_name AS target_name
       FROM share_invites i LEFT JOIN users u ON u.id = COALESCE(i.patient_id, i.clinician_id)
       WHERE i.created_by = ? AND i.consumed_at IS NULL AND i.expires_at > ?
       ORDER BY i.id DESC`
    )
    .all(userId, iso()) as OpenInvite[];
}

export function cancelInvite(id: number, createdBy: number): boolean {
  const r = db
    .prepare("UPDATE share_invites SET consumed_at = ?, consumed_by = ? WHERE id = ? AND created_by = ? AND consumed_at IS NULL")
    .run(iso(), createdBy, id, createdBy);
  return Boolean(r.changes);
}

export function inviteByCode(code: string): ShareInviteRow | undefined {
  return db.prepare("SELECT * FROM share_invites WHERE code_hash = ?").get(hashCode(code)) as ShareInviteRow | undefined;
}

export type ClaimResult =
  | { ok: true; grantId: number; patientId: number; clinicianId: number; otherName: string }
  | { ok: false; error: string };

/**
 * Consume a code and create the grant in one transaction. A patient claims a
 * clinician-created code; a clinician claims a patient-created one.
 */
export function claimInvite(code: string, actor: { id: number; role: "patient" | "clinician" }): ClaimResult {
  return tx(() => {
    const invite = inviteByCode(code);
    if (!invite) return { ok: false as const, error: "That code does not exist. Check it and try again." };
    if (invite.consumed_at) return { ok: false as const, error: "That code has already been used. Ask for a new one." };
    if (invite.expires_at <= iso()) return { ok: false as const, error: "That code has expired. Ask for a new one." };

    const patientId = invite.created_by_role === "clinician" ? actor.id : invite.patient_id;
    const clinicianId = invite.created_by_role === "clinician" ? invite.clinician_id : actor.id;
    if (invite.created_by_role === "clinician" && actor.role !== "patient")
      return { ok: false as const, error: "This code is meant for a patient." };
    if (invite.created_by_role === "patient" && actor.role !== "clinician")
      return { ok: false as const, error: "This code is meant for a clinician." };
    if (!patientId || !clinicianId) return { ok: false as const, error: "That code is incomplete. Ask for a new one." };
    if (!isGrantableClinician(clinicianId))
      return { ok: false as const, error: "That clinician is not verified or is suspended, so access cannot be granted." };

    const now = iso();
    // One live grant per pair: a claim replaces an earlier grant rather than stacking.
    db.prepare(
      `UPDATE share_grants SET revoked_at = ?, end_reason = 'replaced'
       WHERE patient_id = ? AND clinician_id = ? AND revoked_at IS NULL`
    ).run(now, patientId, clinicianId);

    const scopes = sanitizeScope((JSON.parse(invite.scope_json) as { scope?: unknown }).scope);
    const expiresAt = new Date(Date.now() + invite.days * DAY).toISOString();
    const grant = db
      .prepare(
        `INSERT INTO share_grants (patient_id, clinician_id, scope_json, created_at, expires_at, revoked_at)
         VALUES (?,?,?,?,?,NULL)`
      )
      .run(patientId, clinicianId, JSON.stringify({ scope: scopes }), now, expiresAt);

    db.prepare("UPDATE share_invites SET consumed_at = ?, consumed_by = ? WHERE id = ?").run(now, actor.id, invite.id);
    audit(actor.id, patientId, "invite.claimed", "share_grant", Number(grant.lastInsertRowid), { clinician_id: clinicianId, days: invite.days });

    const patientName = nameOf(patientId);
    const clinicianName = nameOf(clinicianId);
    queueNotification({
      userId: clinicianId,
      kind: "grant",
      title: "New shared record",
      body: `${patientName} granted you access for ${invite.days} day${invite.days === 1 ? "" : "s"}.`,
      link: `/clinician/patients/${patientId}`,
      dedupeKey: `grant-created:${Number(grant.lastInsertRowid)}`,
    });
    queueNotification({
      userId: patientId,
      kind: "grant",
      title: "Access granted",
      body: `${clinicianName} can now open your record for ${invite.days} day${invite.days === 1 ? "" : "s"}.`,
      link: "/care/access",
      dedupeKey: `grant-created:${Number(grant.lastInsertRowid)}`,
    });

    return {
      ok: true as const,
      grantId: Number(grant.lastInsertRowid),
      patientId,
      clinicianId,
      otherName: actor.role === "patient" ? clinicianName : patientName,
    };
  });
}

export type GrantAccessResult = { ok: true; grantId: number } | { ok: false; error: string };

/**
 * Direct grant (no code). One live grant per pair; a new grant replaces the
 * old one and both sides get a notification row in the same transaction.
 */
export function grantAccess(input: {
  patientId: number;
  clinicianId: number;
  scopes: Scope[];
  days: number;
  actorId: number;
}): GrantAccessResult {
  return tx(() => {
    if (!isGrantableClinician(input.clinicianId))
      return { ok: false as const, error: "That clinician is not verified or is suspended, so access cannot be granted." };
    const now = iso();
    db.prepare(
      `UPDATE share_grants SET revoked_at = ?, end_reason = 'replaced'
       WHERE patient_id = ? AND clinician_id = ? AND revoked_at IS NULL`
    ).run(now, input.patientId, input.clinicianId);
    const scopes = sanitizeScope(input.scopes);
    const expiresAt = new Date(Date.now() + input.days * DAY).toISOString();
    const r = db
      .prepare(
        `INSERT INTO share_grants (patient_id, clinician_id, scope_json, created_at, expires_at, revoked_at)
         VALUES (?,?,?,?,?,NULL)`
      )
      .run(input.patientId, input.clinicianId, JSON.stringify({ scope: scopes }), now, expiresAt);
    const grantId = Number(r.lastInsertRowid);
    audit(input.actorId, input.patientId, "share.granted", "share_grant", grantId, {
      clinician_id: input.clinicianId,
      days: input.days,
    });
    const patientName = nameOf(input.patientId);
    const clinicianName = nameOf(input.clinicianId);
    queueNotification({
      userId: input.clinicianId,
      kind: "grant",
      title: "New shared record",
      body: `${patientName} granted you access for ${input.days} day${input.days === 1 ? "" : "s"}.`,
      link: `/clinician/patients/${input.patientId}`,
      dedupeKey: `grant-created:${grantId}`,
    });
    queueNotification({
      userId: input.patientId,
      kind: "grant",
      title: "Access granted",
      body: `${clinicianName} can now open your record for ${input.days} day${input.days === 1 ? "" : "s"}.`,
      link: "/care/access",
      dedupeKey: `grant-created:${grantId}`,
    });
    return { ok: true as const, grantId };
  });
}

/* ---------------------------------------------------------------- lifecycle */

/**
 * There is no scheduler in a single-process demo. Expiry notices are raised the
 * next time the patient or clinician opens a page, once per threshold.
 */
export function ensureGrantNotices(patientId: number): void {
  const grants = db.prepare("SELECT * FROM share_grants WHERE patient_id = ?").all(patientId) as ShareGrantRow[];
  for (const g of grants) {
    if (g.revoked_at) continue;
    const days = daysUntil(g.expires_at);
    if (days <= 0) {
      notice("grant-expired", g, "Access expired", `Access to your shared record has ended.`, `Access to the record has ended.`);
      continue;
    }
    const bucket = days <= 1 ? 1 : days <= 3 ? 3 : 0;
    if (bucket) {
      notice(
        `grant-expiring:${g.id}:${bucket}`,
        g,
        "Access expires soon",
        `Access ends in ${days} day${days === 1 ? "" : "s"}. Renew it if you still want your clinician to see the record.`,
        `Access to the record ends in ${days} day${days === 1 ? "" : "s"}.`
      );
    }
  }
}

function notice(
  keyPrefix: string,
  g: ShareGrantRow,
  title: string,
  patientBody: string,
  clinicianBody: string
): void {
  queueNotification({
    userId: g.patient_id,
    kind: "expiry",
    title,
    body: patientBody,
    link: "/care/access",
    dedupeKey: `${keyPrefix.startsWith("grant-expiring") ? keyPrefix : `grant-expired:${g.id}`}`,
  });
  queueNotification({
    userId: g.clinician_id,
    kind: "expiry",
    title,
    body: clinicianBody,
    link: `/clinician/patients/${g.patient_id}`,
    dedupeKey: `${keyPrefix.startsWith("grant-expiring") ? `${keyPrefix}:clinician` : `grant-expired:${g.id}:clinician`}`,
  });
}

export function daysLeftLabel(expiresAt: string): string {
  const days = daysUntil(expiresAt);
  if (days <= 0) return "expired";
  if (days === 1) return "1 day left";
  return `${days} days left`;
}

/* -------------------------------------------------------------------- views */

/**
 * A day-level view ledger. The first open on a given day notifies the patient,
 * so "shared" produces a visible acknowledgment instead of silence.
 */
export function recordGrantView(grant: ShareGrantRow, clinicianId: number, day: string): { firstToday: boolean; views: number } {
  const before = db
    .prepare("SELECT views FROM grant_views WHERE grant_id = ? AND viewed_day = ?")
    .get(grant.id, day) as { views: number } | undefined;
  db.prepare(
    `INSERT INTO grant_views (grant_id, clinician_id, patient_id, viewed_day, viewed_at, views)
     VALUES (?,?,?,?,?,1)
     ON CONFLICT(grant_id, viewed_day) DO UPDATE SET viewed_at = excluded.viewed_at`
  ).run(grant.id, clinicianId, grant.patient_id, day, iso());
  const views = before?.views ?? 1;
  if (!before) {
    queueNotification({
      userId: grant.patient_id,
      kind: "view",
      title: "Your record was opened",
      body: `${nameOf(clinicianId)} opened your shared record today.`,
      link: "/care/access",
      dedupeKey: `view:${grant.id}:${day}`,
    });
  }
  return { firstToday: !before, views };
}

export type ViewRow = GrantViewRow & { clinician: string };

export function viewsForPatient(patientId: number, limit = 12): ViewRow[] {
  return db
    .prepare(
      `SELECT v.*, u.display_name AS clinician FROM grant_views v JOIN users u ON u.id = v.clinician_id
       WHERE v.patient_id = ? ORDER BY v.viewed_day DESC, v.viewed_at DESC LIMIT ?`
    )
    .all(patientId, limit) as ViewRow[];
}

/* ----------------------------------------------------------------- messages */

export function sendMessage(input: { patientId: number; clinicianId: number; grantId: number | null; body: string }): number {
  const now = iso();
  const r = db
    .prepare(
      `INSERT INTO patient_messages (patient_id, clinician_id, grant_id, body, created_at, sender_role)
       VALUES (?,?,?,?,?,'clinician')`
    )
    .run(input.patientId, input.clinicianId, input.grantId, input.body, now);
  audit(input.clinicianId, input.patientId, "clinician.message", "patient_message", Number(r.lastInsertRowid));
  queueNotification({
    userId: input.patientId,
    kind: "message",
    title: "New message from your clinician",
    body: "Open Messages to read it. The message is not included in this notice.",
    link: `/care/messages?clinician=${input.clinicianId}`,
    dedupeKey: `message:${Number(r.lastInsertRowid)}`,
  });
  publish(input.patientId, "message");
  return Number(r.lastInsertRowid);
}

/** Patient reply in the same one-to-one thread. */
export function replyToClinician(input: { patientId: number; clinicianId: number; grantId: number; body: string }): number {
  const now = iso();
  const r = db
    .prepare(
      `INSERT INTO patient_messages (patient_id, clinician_id, grant_id, body, created_at, sender_role)
       VALUES (?,?,?,?,?,'patient')`
    )
    .run(input.patientId, input.clinicianId, input.grantId, input.body, now);
  audit(input.patientId, input.patientId, "patient.message", "patient_message", Number(r.lastInsertRowid));
  queueNotification({
    userId: input.clinicianId,
    kind: "message",
    title: "Patient replied",
    body: "A patient replied in the shared thread. The message is not included in this notice.",
    link: `/clinician/patients/${input.patientId}?tab=messages`,
    dedupeKey: `message:${Number(r.lastInsertRowid)}:reply`,
  });
  publish(input.patientId, "message");
  return Number(r.lastInsertRowid);
}

export type MessageRow = PatientMessageRow & { clinician: string; clinician_title: string | null };

/** The newest `limit` messages, returned oldest first so the thread reads top to bottom. */
export function messagesForClinician(patientId: number, clinicianId: number, limit = 30): MessageRow[] {
  const rows = db
    .prepare(
      `SELECT m.*, u.display_name AS clinician, cp.title AS clinician_title
       FROM patient_messages m JOIN users u ON u.id = m.clinician_id
       LEFT JOIN clinician_profiles cp ON cp.user_id = m.clinician_id
       WHERE m.patient_id = ? AND m.clinician_id = ? ORDER BY m.id DESC LIMIT ?`
    )
    .all(patientId, clinicianId, limit) as MessageRow[];
  return rows.reverse();
}

export function unreadForClinician(patientId: number, clinicianId: number): number {
  return (
    db
      .prepare(
        "SELECT count(*) AS c FROM patient_messages WHERE patient_id = ? AND clinician_id = ? AND sender_role = 'patient' AND read_at IS NULL"
      )
      .get(patientId, clinicianId) as { c: number }
  ).c;
}

/** The newest `limit` messages, returned oldest first so the thread reads top to bottom. */
export function messagesForPatient(patientId: number, limit = 20): MessageRow[] {
  const rows = db
    .prepare(
      `SELECT m.*, u.display_name AS clinician, cp.title AS clinician_title
       FROM patient_messages m JOIN users u ON u.id = m.clinician_id
       LEFT JOIN clinician_profiles cp ON cp.user_id = m.clinician_id
       WHERE m.patient_id = ? ORDER BY m.id DESC LIMIT ?`
    )
    .all(patientId, limit) as MessageRow[];
  return rows.reverse();
}

export function unreadMessages(patientId: number): number {
  return (
    db
      .prepare(
        "SELECT count(*) AS c FROM patient_messages WHERE patient_id = ? AND sender_role = 'clinician' AND read_at IS NULL"
      )
      .get(patientId) as { c: number }
  ).c;
}

/** One patient–clinician conversation, oldest first. */
export function messagesForPatientThread(patientId: number, clinicianId: number, limit = 100): MessageRow[] {
  const rows = db
    .prepare(
      `SELECT m.*, u.display_name AS clinician, cp.title AS clinician_title
       FROM patient_messages m JOIN users u ON u.id = m.clinician_id
       LEFT JOIN clinician_profiles cp ON cp.user_id = m.clinician_id
       WHERE m.patient_id = ? AND m.clinician_id = ? ORDER BY m.id DESC LIMIT ?`
    )
    .all(patientId, clinicianId, limit) as MessageRow[];
  return rows.reverse();
}

export function unreadMessagesForThread(patientId: number, clinicianId: number): number {
  return (
    db
      .prepare(
        "SELECT count(*) AS c FROM patient_messages WHERE patient_id = ? AND clinician_id = ? AND sender_role = 'clinician' AND read_at IS NULL"
      )
      .get(patientId, clinicianId) as { c: number }
  ).c;
}

/** Total unread patient replies across a clinician's active shared records. */
export function unreadRepliesForClinician(clinicianId: number): number {
  return (
    db
      .prepare(
        `SELECT count(*) AS c FROM patient_messages m
         JOIN share_grants g ON g.id = m.grant_id
         WHERE m.clinician_id = ? AND m.sender_role = 'patient' AND m.read_at IS NULL
           AND g.revoked_at IS NULL AND g.expires_at > ?`
      )
      .get(clinicianId, iso()) as { c: number }
  ).c;
}

/** Mark one conversation (or the whole inbox) read and return a receipt to each clinician. */
export function markMessagesRead(patientId: number, clinicianId?: number): { count: number; clinicianIds: number[] } {
  const rows = (
    clinicianId === undefined
      ? db
          .prepare(
            "SELECT id, clinician_id FROM patient_messages WHERE patient_id = ? AND sender_role = 'clinician' AND read_at IS NULL"
          )
          .all(patientId)
      : db
          .prepare(
            "SELECT id, clinician_id FROM patient_messages WHERE patient_id = ? AND clinician_id = ? AND sender_role = 'clinician' AND read_at IS NULL"
          )
          .all(patientId, clinicianId)
  ) as { id: number; clinician_id: number }[];
  if (!rows.length) return { count: 0, clinicianIds: [] };
  const now = iso();
  const upd = db.prepare("UPDATE patient_messages SET read_at = ? WHERE id = ?");
  for (const r of rows) {
    upd.run(now, r.id);
    queueNotification({
      userId: r.clinician_id,
      kind: "message",
      title: "Message read",
      body: "The patient opened your message.",
      link: `/clinician/patients/${patientId}?tab=messages`,
      dedupeKey: `message-read:${r.id}`,
    });
  }
  return { count: rows.length, clinicianIds: [...new Set(rows.map((r) => r.clinician_id))] };
}

/** A clinician opens the patient's replies; the patient gets a read receipt. */
export function markMessagesReadByClinician(patientId: number, clinicianId: number): number {
  const rows = db
    .prepare(
      "SELECT id FROM patient_messages WHERE patient_id = ? AND clinician_id = ? AND sender_role = 'patient' AND read_at IS NULL"
    )
    .all(patientId, clinicianId) as { id: number }[];
  if (!rows.length) return 0;
  const now = iso();
  const upd = db.prepare("UPDATE patient_messages SET read_at = ? WHERE id = ?");
  for (const r of rows) {
    upd.run(now, r.id);
    queueNotification({
      userId: patientId,
      kind: "message",
      title: "Reply read",
      body: "Your clinician opened your reply.",
      link: `/care/messages?clinician=${clinicianId}`,
      dedupeKey: `message-read:${r.id}:patient`,
    });
  }
  return rows.length;
}

/** Patient sets a clinician's place in the care team. */
export function setGrantRole(patientId: number, grantId: number, role: string): boolean {
  const r = db
    .prepare("UPDATE share_grants SET role = ? WHERE id = ? AND patient_id = ? AND revoked_at IS NULL")
    .run(role, grantId, patientId);
  return Boolean(r.changes);
}

/* --------------------------------------------------------------- appointments */

export function createAppointment(input: {
  patientId: number;
  clinicianId: number | null;
  scheduledFor: string;
  note: string;
}): number {
  const now = iso();
  const r = db
    .prepare(
      `INSERT INTO appointments (patient_id, clinician_id, scheduled_for, status, patient_note, created_at)
       VALUES (?,?,?, 'scheduled', ?, ?)`
    )
    .run(input.patientId, input.clinicianId, input.scheduledFor, input.note || null, now);
  publish(input.patientId, "appointment");
  audit(input.patientId, input.patientId, "appointment.created", "appointment", Number(r.lastInsertRowid), {
    clinician_id: input.clinicianId,
  });
  if (input.clinicianId) {
    queueNotification({
      userId: input.clinicianId,
      kind: "appointment",
      title: "Visit scheduled",
      body: `${nameOf(input.patientId)} scheduled a visit.`,
      link: `/clinician/patients/${input.patientId}?tab=visits`,
      dedupeKey: `appointment:${Number(r.lastInsertRowid)}`,
    });
  }
  return Number(r.lastInsertRowid);
}

export type AppointmentWithName = AppointmentRow & { clinician: string | null };

export function appointmentsForPatient(patientId: number, limit = 12): AppointmentWithName[] {
  return db
    .prepare(
      `SELECT a.*, u.display_name AS clinician FROM appointments a
       LEFT JOIN users u ON u.id = a.clinician_id
       WHERE a.patient_id = ? ORDER BY a.scheduled_for DESC LIMIT ?`
    )
    .all(patientId, limit) as AppointmentWithName[];
}

/** The soonest visit still ahead, for the home card and the summary date. */
export function nextAppointmentForPatient(patientId: number): AppointmentWithName | undefined {
  return db
    .prepare(
      `SELECT a.*, u.display_name AS clinician FROM appointments a
       LEFT JOIN users u ON u.id = a.clinician_id
       WHERE a.patient_id = ? AND a.status = 'scheduled' AND a.scheduled_for > ?
       ORDER BY a.scheduled_for ASC LIMIT 1`
    )
    .get(patientId, iso()) as AppointmentWithName | undefined;
}

export function appointmentForPatient(patientId: number, id: number): AppointmentWithName | undefined {
  return db
    .prepare(
      `SELECT a.*, u.display_name AS clinician FROM appointments a
       LEFT JOIN users u ON u.id = a.clinician_id
       WHERE a.patient_id = ? AND a.id = ?`
    )
    .get(patientId, id) as AppointmentWithName | undefined;
}

/** Clinician records the outcome. The patient is notified; the note is visible to them. */
export function completeAppointment(id: number, clinicianId: number, note: string): { patientId: number } | null {
  const row = db.prepare("SELECT * FROM appointments WHERE id = ?").get(id) as AppointmentRow | undefined;
  if (!row) return null;
  const now = iso();
  db.prepare("UPDATE appointments SET status='completed', post_visit_note=?, updated_at=? WHERE id=?").run(note, now, id);
  audit(clinicianId, row.patient_id, "appointment.completed", "appointment", id);
  publish(row.patient_id, "appointment");
  queueNotification({
    userId: row.patient_id,
    kind: "appointment",
    title: "Visit note added",
    body: "Your clinician added a note to the visit. It is in Prepare for your visit.",
    link: "/prepare/visits",
    dedupeKey: `appointment-note:${id}`,
  });
  return { patientId: row.patient_id };
}

/** How much of a grant's window is left, 0 to 100, for the little bar beside "days left". */
export function grantRemainingPct(createdAt: string, expiresAt: string, now = Date.now()): number {
  const total = new Date(expiresAt).getTime() - new Date(createdAt).getTime();
  if (!(total > 0)) return 0;
  return Math.max(0, Math.min(100, Math.round(((new Date(expiresAt).getTime() - now) / total) * 100)));
}
