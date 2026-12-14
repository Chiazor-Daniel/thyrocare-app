import { describe, expect, it } from "vitest";
import { db } from "../helpers/db";
import { runScheduledWork } from "@/lib/scheduler";

const future = (hours: number) => new Date(Date.now() + hours * 3600_000).toISOString();

describe("scheduled work", () => {
  it("queues one visit reminder and leaves duplicate runs idempotent", async () => {
    const grant = db
      .prepare("SELECT id FROM share_grants WHERE patient_id = 2 AND clinician_id = 3 AND revoked_at IS NULL ORDER BY id DESC LIMIT 1")
      .get() as { id: number };
    const appt = db
      .prepare(
        `INSERT INTO appointments (patient_id, clinician_id, scheduled_for, status, created_at)
         VALUES (2, 3, ?, 'scheduled', ?)`
      )
      .run(future(12), new Date().toISOString());
    const id = Number(appt.lastInsertRowid);

    const first = await runScheduledWork();
    expect(first.grantsChecked).toBeGreaterThan(0);
    expect(first.remindersQueued).toBeGreaterThan(0);

    const second = await runScheduledWork();
    expect(second.remindersQueued).toBe(0);

    const patientReminder = db
      .prepare("SELECT count(*) AS c FROM notifications WHERE user_id=2 AND dedupe_key=?")
      .get(`appointment-reminder:${id}:24`) as { c: number };
    const clinicianReminder = db
      .prepare("SELECT count(*) AS c FROM notifications WHERE user_id=3 AND dedupe_key=?")
      .get(`appointment-reminder:${id}:24:clinician`) as { c: number };
    expect(patientReminder.c).toBe(1);
    expect(clinicianReminder.c).toBe(1);
    expect(grant.id).toBeGreaterThan(0);
  });
});
