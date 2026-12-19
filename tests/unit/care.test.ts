import { describe, expect, it } from "vitest";
import { db } from "../helpers/db";
import {
  appointmentForPatient,
  grantAccess,
  appointmentsForPatient,
  claimInvite,
  completeAppointment,
  createAppointment,
  createInvite,
  daysUntil,
  ensureGrantNotices,
  grantStatus,
  markMessagesRead,
  markMessagesReadByClinician,
  messagesForClinician,
  messagesForPatient,
  messagesForPatientThread,
  replyToClinician,
  setGrantRole,
  unreadForClinician,
  unreadMessagesForThread,
  unreadRepliesForClinician,
  normalizeCode,
  recordGrantView,
  sendMessage,
  unreadMessages,
  viewsForPatient,
} from "@/lib/care";
import { isGrantableClinician } from "@/lib/access";

const future = (days: number) => new Date(Date.now() + days * 864e5).toISOString();
const past = (days: number) => new Date(Date.now() - days * 864e5).toISOString();

describe("grant lifecycle helpers", () => {
  it("classifies active, expired and revoked grants", () => {
    expect(grantStatus({ expires_at: future(2), revoked_at: null })).toBe("active");
    expect(grantStatus({ expires_at: past(2), revoked_at: null })).toBe("expired");
    expect(grantStatus({ expires_at: future(2), revoked_at: past(1) })).toBe("revoked");
    expect(daysUntil(future(2))).toBe(2);
    expect(daysUntil(past(1))).toBeLessThanOrEqual(0);
  });
});

describe("share invitations", () => {
  it("lets a patient invite a verified clinician into a scoped grant", () => {
    const invite = createInvite({ createdBy: 1, role: "patient", scopes: ["summary", "labs", "amend"], days: 14 });
    expect(invite.code).toMatch(/^[A-Z2-9]{8}$/);

    const claimed = claimInvite(normalizeCode(invite.code.toLowerCase()), { id: 3, role: "clinician" });
    expect(claimed.ok).toBe(true);
    if (!claimed.ok) return;

    const grant = db.prepare("SELECT * FROM share_grants WHERE id = ?").get(claimed.grantId) as { scope_json: string; expires_at: string };
    expect(JSON.parse(grant.scope_json).scope).toEqual(["summary", "labs", "amend"]);
    expect(daysUntil(grant.expires_at)).toBeGreaterThan(13);
    expect(db.prepare("SELECT consumed_at FROM share_invites WHERE id = ?").get(invite.id)).toMatchObject({ consumed_at: expect.any(String) });
  });

  it("never lets a clinician self-grant medication changes through a code", () => {
    const invite = createInvite({ createdBy: 3, role: "clinician", scopes: ["summary", "labs", "amend"], days: 5 });
    const claimed = claimInvite(invite.code, { id: 2, role: "patient" });
    expect(claimed.ok).toBe(true);
    if (!claimed.ok) return;
    const grant = db.prepare("SELECT scope_json FROM share_grants WHERE id = ?").get(claimed.grantId) as { scope_json: string };
    expect(JSON.parse(grant.scope_json).scope).toEqual(["summary", "labs"]);
  });

  it("rejects the wrong role, re-use and expiry", () => {
    const clinicianInvite = createInvite({ createdBy: 3, role: "clinician", scopes: ["summary"], days: 5 });
    expect(claimInvite(clinicianInvite.code, { id: 3, role: "clinician" })).toMatchObject({ ok: false });

    const patientInvite = createInvite({ createdBy: 1, role: "patient", scopes: ["summary"], days: 5 });
    expect(claimInvite(patientInvite.code, { id: 3, role: "clinician" }).ok).toBe(true);
    expect(claimInvite(patientInvite.code, { id: 3, role: "clinician" })).toMatchObject({ ok: false, error: expect.stringMatching(/used/i) });

    const stale = createInvite({ createdBy: 1, role: "patient", scopes: ["summary"], days: 5 });
    db.prepare("UPDATE share_invites SET expires_at = ? WHERE id = ?").run(past(1), stale.id);
    expect(claimInvite(stale.code, { id: 3, role: "clinician" })).toMatchObject({ ok: false, error: expect.stringMatching(/expired/i) });
  });

  it("refuses a grant to an unverified clinician", () => {
    db.prepare("UPDATE clinician_profiles SET verification_status='unverified' WHERE user_id=3").run();
    expect(isGrantableClinician(3)).toBe(false);
    const invite = createInvite({ createdBy: 3, role: "clinician", scopes: ["summary"], days: 5 });
    expect(claimInvite(invite.code, { id: 1, role: "patient" })).toMatchObject({ ok: false, error: expect.stringMatching(/verified/i) });
    db.prepare("UPDATE clinician_profiles SET verification_status='verified' WHERE user_id=3").run();
    expect(isGrantableClinician(3)).toBe(true);
  });
});

describe("direct grants", () => {
  it("replaces the live grant for the pair and notifies both sides", () => {
    const result = grantAccess({ patientId: 1, clinicianId: 3, scopes: ["summary", "labs"], days: 10, actorId: 1 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const grant = db.prepare("SELECT * FROM share_grants WHERE id = ?").get(result.grantId) as { scope_json: string; expires_at: string };
    expect(JSON.parse(grant.scope_json).scope).toEqual(["summary", "labs"]);
    expect(daysUntil(grant.expires_at)).toBe(10);
    const live = db
      .prepare("SELECT count(*) AS c FROM share_grants WHERE patient_id=1 AND clinician_id=3 AND revoked_at IS NULL")
      .get() as { c: number };
    expect(live.c).toBe(1);
    const notices = db
      .prepare("SELECT count(*) AS c FROM notifications WHERE dedupe_key=?")
      .get(`grant-created:${result.grantId}`) as { c: number };
    expect(notices.c).toBe(2);
  });

  it("refuses an unverified clinician", () => {
    db.prepare("UPDATE clinician_profiles SET verification_status='unverified' WHERE user_id=3").run();
    const result = grantAccess({ patientId: 1, clinicianId: 3, scopes: ["summary"], days: 5, actorId: 1 });
    expect(result.ok).toBe(false);
    db.prepare("UPDATE clinician_profiles SET verification_status='verified' WHERE user_id=3").run();
  });
});

describe("care team roles", () => {
  it("lets the patient label a clinician's place in the team", () => {
    const grant = db
      .prepare("SELECT id FROM share_grants WHERE patient_id = 2 AND clinician_id = 3 AND revoked_at IS NULL ORDER BY id DESC LIMIT 1")
      .get() as { id: number };
    expect(setGrantRole(2, grant.id, "primary")).toBe(true);
    expect(db.prepare("SELECT role FROM share_grants WHERE id = ?").get(grant.id)).toMatchObject({ role: "primary" });
    expect(setGrantRole(1, grant.id, "specialist")).toBe(false);
  });
});

describe("views, messages and visits", () => {
  it("records one view notification per day and exposes the ledger", () => {
    const grant = db.prepare("SELECT * FROM share_grants WHERE patient_id=2 AND clinician_id=3 AND revoked_at IS NULL").get() as {
      id: number;
      patient_id: number;
      clinician_id: number;
      expires_at: string;
      revoked_at: null;
      scope_json: string;
      created_at: string;
    };
    const day = "2026-12-11";
    expect(recordGrantView(grant, 3, day).firstToday).toBe(true);
    expect(recordGrantView(grant, 3, day)).toMatchObject({ firstToday: false, views: 1 });
    expect(viewsForPatient(2).some((v) => v.viewed_day === day && v.views === 1)).toBe(true);
    const notices = db
      .prepare("SELECT count(*) AS c FROM notifications WHERE user_id=2 AND dedupe_key=?")
      .get(`view:${grant.id}:${day}`) as { c: number };
    expect(notices.c).toBe(1);
  });

  it("carries a clinician message to the patient and a read receipt back", () => {
    const msg = sendMessage({ patientId: 1, clinicianId: 3, grantId: null, body: "Your latest labs look stable." });
    expect(unreadMessages(1)).toBeGreaterThan(0);
    expect(messagesForPatient(1).at(-1)).toMatchObject({ id: msg, body: "Your latest labs look stable.", sender_role: "clinician" });
    expect(markMessagesRead(1).count).toBeGreaterThan(0);
    expect(unreadMessages(1)).toBe(0);
    const receipt = db
      .prepare("SELECT count(*) AS c FROM notifications WHERE user_id=3 AND dedupe_key=?")
      .get(`message-read:${msg}`) as { c: number };
    expect(receipt.c).toBe(1);
  });

  it("returns each thread oldest first, so the conversation reads top to bottom", () => {
    const first = sendMessage({ patientId: 1, clinicianId: 3, grantId: null, body: "First note." });
    const second = sendMessage({ patientId: 1, clinicianId: 3, grantId: null, body: "Second note." });
    const inbox = messagesForPatient(1);
    expect(inbox.findIndex((m) => m.id === first)).toBeLessThan(inbox.findIndex((m) => m.id === second));
    expect(inbox.at(-1)?.id).toBe(second);

    const thread = messagesForClinician(1, 3);
    expect(thread.map((m) => m.id)).toContain(first);
    expect(thread.at(-1)?.id).toBe(second);
  });

  it("lets the patient reply and the clinician mark it read", () => {
    const grant = db
      .prepare("SELECT id FROM share_grants WHERE patient_id = 1 AND clinician_id = 3 AND revoked_at IS NULL ORDER BY id DESC LIMIT 1")
      .get() as { id: number };
    const id = replyToClinician({ patientId: 1, clinicianId: 3, grantId: grant.id, body: "Thanks, noted." });
    expect(unreadForClinician(1, 3)).toBeGreaterThan(0);
    expect(messagesForClinician(1, 3).at(-1)).toMatchObject({ id, sender_role: "patient", body: "Thanks, noted." });
    // The patient's own read action must not consume their reply's unread state for the clinician.
    markMessagesRead(1);
    expect(unreadForClinician(1, 3)).toBeGreaterThan(0);
    expect(markMessagesReadByClinician(1, 3)).toBeGreaterThan(0);
    expect(unreadForClinician(1, 3)).toBe(0);
    const receipt = db
      .prepare("SELECT count(*) AS c FROM notifications WHERE user_id=1 AND dedupe_key=?")
      .get(`message-read:${id}:patient`) as { c: number };
    expect(receipt.c).toBe(1);
  });

  it("loads one patient thread in order and marks only the selected conversation read", () => {
    const grant = db
      .prepare("SELECT id FROM share_grants WHERE patient_id = 1 AND clinician_id = 3 AND revoked_at IS NULL ORDER BY id DESC LIMIT 1")
      .get() as { id: number };
    sendMessage({ patientId: 1, clinicianId: 3, grantId: grant.id, body: "Thread A" });
    sendMessage({ patientId: 1, clinicianId: 4, grantId: null, body: "Thread B" });
    expect(unreadMessagesForThread(1, 3)).toBeGreaterThan(0);
    expect(unreadMessagesForThread(1, 4)).toBe(1);
    const threadA = messagesForPatientThread(1, 3);
    expect(threadA.some((m) => m.body === "Thread A")).toBe(true);
    expect(threadA.some((m) => m.body === "Thread B")).toBe(false);
    markMessagesRead(1, 3);
    expect(unreadMessagesForThread(1, 3)).toBe(0);
    expect(unreadMessagesForThread(1, 4)).toBe(1);
    markMessagesRead(1, 4);
    expect(unreadMessagesForThread(1, 4)).toBe(0);

    replyToClinician({ patientId: 1, clinicianId: 3, grantId: grant.id, body: "Reply for the inbox badge" });
    expect(unreadRepliesForClinician(3)).toBeGreaterThan(0);
    expect(unreadRepliesForClinician(4)).toBe(0);
  });

  it("creates a visit, records the note and notifies the patient", () => {
    const id = createAppointment({
      patientId: 1,
      clinicianId: 3,
      scheduledFor: future(3),
      note: "Morning appointment",
    });
    expect(appointmentForPatient(1, id)).toMatchObject({ patient_note: "Morning appointment", status: "scheduled" });
    expect(completeAppointment(id, 3, "Keep the current dose.")).toEqual({ patientId: 1 });
    expect(appointmentsForPatient(1).find((a) => a.id === id)).toMatchObject({
      status: "completed",
      post_visit_note: "Keep the current dose.",
    });
    const note = db
      .prepare("SELECT count(*) AS c FROM notifications WHERE user_id=1 AND dedupe_key=?")
      .get(`appointment-note:${id}`) as { c: number };
    expect(note.c).toBe(1);
  });
});

describe("expiry notices", () => {
  it("queues one warning per threshold, on every visit", () => {
    const grant = db
      .prepare(
        `INSERT INTO share_grants (patient_id, clinician_id, scope_json, created_at, expires_at, revoked_at)
         VALUES (1, 3, ?, ?, ?, NULL)`
      )
      .run(JSON.stringify({ scope: ["summary"] }), new Date().toISOString(), future(2));
    const grantId = Number(grant.lastInsertRowid);
    ensureGrantNotices(1);
    ensureGrantNotices(1);
    const patientNotices = db
      .prepare("SELECT count(*) AS c FROM notifications WHERE user_id=1 AND dedupe_key=?")
      .get(`grant-expiring:${grantId}:3`) as { c: number };
    const clinicianNotices = db
      .prepare("SELECT count(*) AS c FROM notifications WHERE user_id=3 AND dedupe_key=?")
      .get(`grant-expiring:${grantId}:3:clinician`) as { c: number };
    expect(patientNotices.c).toBe(1);
    expect(clinicianNotices.c).toBe(1);
  });
});
