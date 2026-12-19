import http from "node:http";
import { describe, expect, it } from "vitest";
import { db } from "../helpers/db";
import { env } from "@/lib/env";
import {
  deliverNotification,
  deliverPending,
  grantNoticeFor,
  markNotificationsRead,
  notificationHref,
  notificationKindLabel,
  notificationsForUser,
  queueNotification,
  recentNotifications,
  sendEmail,
  unreadNonMessageNotificationCount,
  unreadNotificationCount,
} from "@/lib/notify";

const mutableEnv = env as unknown as { notifyWebhookUrl?: string; resendApiKey?: string; resendApiUrl?: string; notifyFrom?: string };

describe("notification log and delivery", () => {
  it("stores one row and ignores a duplicate dedupe key", () => {
    const id = queueNotification({ userId: 2, kind: "grant", title: "Shared", body: "A record was shared.", link: "/prepare/share", dedupeKey: "unit:grant:1" });
    expect(id).not.toBeNull();
    expect(queueNotification({ userId: 2, kind: "grant", title: "Shared", body: "A record was shared.", dedupeKey: "unit:grant:1" })).toBeNull();
    expect(unreadNotificationCount(2)).toBeGreaterThan(0);
    markNotificationsRead(2);
    expect(unreadNotificationCount(2)).toBe(0);
    expect(recentNotifications(2, 5).length).toBeGreaterThan(0);
  });

  it("finds the latest receipt for a grant without matching a longer id", () => {
    queueNotification({ userId: 1, kind: "revoke", title: "Ended", body: "Access ended.", dedupeKey: "grant-revoked:10" });
    queueNotification({ userId: 1, kind: "revoke", title: "Ended", body: "Access ended.", dedupeKey: "grant-revoked:1:patient" });
    expect(grantNoticeFor(1, 1)?.dedupe_key).toBe("grant-revoked:1:patient");
    expect(grantNoticeFor(1, 10)?.dedupe_key).toBe("grant-revoked:10");
  });

  it("keeps message alerts out of the Updates ledger while retaining unread message notices", () => {
    queueNotification({ userId: 4, kind: "grant", title: "Access changed", body: "Access changed." });
    queueNotification({ userId: 4, kind: "message", title: "New message", body: "Open Messages." });
    expect(unreadNotificationCount(4)).toBe(2);
    expect(unreadNonMessageNotificationCount(4)).toBe(1);
    const updates = notificationsForUser(4, { excludeKinds: ["message"] });
    expect(updates.map((n) => n.kind)).toEqual(["grant"]);
    expect(notificationsForUser(4, { unreadOnly: true, excludeKinds: ["message"] }).length).toBe(1);
    markNotificationsRead(4, { excludeKinds: ["message"] });
    expect(unreadNonMessageNotificationCount(4)).toBe(0);
    expect(unreadNotificationCount(4)).toBe(1);
    markNotificationsRead(4);
    expect(unreadNotificationCount(4)).toBe(0);
  });

  it("routes notifications to the right destination and labels activity kinds", () => {
    expect(notificationHref("patient", { kind: "message", link: "/care/messages?clinician=3" })).toBe(
      "/care/messages?clinician=3"
    );
    expect(notificationHref("patient", { kind: "message", link: "/prepare/share" })).toBe("/care/messages");
    expect(notificationHref("patient", { kind: "grant", link: "/prepare/share" })).toBe("/care/access");
    expect(notificationHref("patient", { kind: "appointment", link: "/prepare" })).toBe("/prepare/visits");
    expect(notificationHref("clinician", { kind: "message", link: "/clinician/patients/2" })).toBe(
      "/clinician/patients/2?tab=messages"
    );
    expect(notificationHref("clinician", { kind: "appointment", link: "/clinician/patients/2" })).toBe(
      "/clinician/patients/2?tab=visits"
    );
    expect(notificationHref("clinician", { kind: "view", link: "/clinician" })).toBe("/clinician");
    expect(notificationKindLabel("grant")).toBe("Access");
    expect(notificationKindLabel("view")).toBe("Record viewed");
    expect(notificationKindLabel("appointment")).toBe("Visit");
    expect(notificationKindLabel("other")).toBe("Update");
  });

  it("marks delivery as skipped when no channel is configured", async () => {
    const id = queueNotification({ userId: 1, kind: "expiry", title: "Expires", body: "Access expires soon.", dedupeKey: "unit:skip:1" }) as number;
    await deliverNotification(id);
    const row = db.prepare("SELECT delivery_status, delivery_error FROM notifications WHERE id=?").get(id) as {
      delivery_status: string;
      delivery_error: string;
    };
    expect(row.delivery_status).toBe("skipped");
    expect(row.delivery_error).toMatch(/NOTIFY_WEBHOOK_URL/);
  });

  it("uses the Resend HTTP API when a key and sender are configured", async () => {
    const received: { auth?: string; body?: Record<string, unknown> }[] = [];
    const server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        received.push({ auth: req.headers.authorization, body: JSON.parse(body) });
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ id: "email_1" }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    const previous = { webhook: mutableEnv.notifyWebhookUrl, key: mutableEnv.resendApiKey, url: mutableEnv.resendApiUrl, from: mutableEnv.notifyFrom };
    mutableEnv.notifyWebhookUrl = undefined;
    mutableEnv.resendApiKey = "re_test_key";
    mutableEnv.resendApiUrl = `http://127.0.0.1:${port}/emails`;
    mutableEnv.notifyFrom = "care@example.test";
    try {
      const id = queueNotification({ userId: 3, kind: "expiry", title: "Expires", body: "Access expires soon.", link: "/prepare/share" }) as number;
      await deliverPending(3);
      const row = db.prepare("SELECT delivery_status FROM notifications WHERE id=?").get(id) as { delivery_status: string };
      expect(row.delivery_status).toBe("sent");
      expect(received[0].auth).toBe("Bearer re_test_key");
      expect(received[0].body).toMatchObject({
        from: "care@example.test",
        to: ["adaeze@demo.local"],
        subject: "[ThyroCare] Expires",
      });
    } finally {
      mutableEnv.notifyWebhookUrl = previous.webhook;
      mutableEnv.resendApiKey = previous.key;
      mutableEnv.resendApiUrl = previous.url;
      mutableEnv.notifyFrom = previous.from;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("sends a transactional email through the same provider", async () => {
    let body: Record<string, unknown> | undefined;
    const server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        body = JSON.parse(raw);
        res.writeHead(200).end("{}");
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    const previous = { key: mutableEnv.resendApiKey, url: mutableEnv.resendApiUrl, from: mutableEnv.notifyFrom };
    mutableEnv.resendApiKey = "re_test_key";
    mutableEnv.resendApiUrl = `http://127.0.0.1:${port}/emails`;
    mutableEnv.notifyFrom = "care@example.test";
    try {
      const result = await sendEmail({ to: "a@example.test", subject: "Reset", text: "One-time link" });
      expect(result.ok).toBe(true);
      expect(body).toMatchObject({ from: "care@example.test", to: ["a@example.test"], subject: "Reset", text: "One-time link" });
    } finally {
      mutableEnv.resendApiKey = previous.key;
      mutableEnv.resendApiUrl = previous.url;
      mutableEnv.notifyFrom = previous.from;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("posts to the configured webhook and records the receipt", async () => {
    const received: unknown[] = [];
    const server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        received.push(JSON.parse(body));
        res.writeHead(200).end("ok");
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    const previous = mutableEnv.notifyWebhookUrl;
    mutableEnv.notifyWebhookUrl = `http://127.0.0.1:${port}/notify`;
    try {
      const id = queueNotification({ userId: 3, kind: "message", title: "New message", body: "Open Shared access.", link: "/prepare/share" }) as number;
      await deliverPending(3);
      const row = db.prepare("SELECT delivery_status, delivered_at FROM notifications WHERE id=?").get(id) as {
        delivery_status: string;
        delivered_at: string | null;
      };
      expect(row.delivery_status).toBe("sent");
      expect(row.delivered_at).toMatch(/^\d{4}-/);
      expect(received[0]).toMatchObject({ event: "thyrocare.notification", kind: "message", title: "New message" });
    } finally {
      mutableEnv.notifyWebhookUrl = previous;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
