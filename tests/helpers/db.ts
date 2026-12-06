import { db } from "@/lib/db";

export { db };

/** Insert a dose row with the minimum columns the schema requires. */
export function insertDose(patientId: number, scheduleId: number, scheduledAt: string, status = "unanswered") {
  db.prepare(
    `INSERT INTO dose_events (schedule_id, patient_id, scheduled_at, response_status)
     VALUES (?, ?, ?, ?)`
  ).run(scheduleId, patientId, scheduledAt, status);
}

export function userCount() {
  return (db.prepare("SELECT count(*) AS c FROM users").get() as { c: number }).c;
}
