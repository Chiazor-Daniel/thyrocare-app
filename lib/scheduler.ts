import { db } from "./db";
import { ensureGrantNotices } from "./care";
import { deliverPending, queueNotification } from "./notify";

/**
 * Single-process scheduler plus an external-cron endpoint. It is deliberately
 * idempotent: every notice has a dedupe key, so running it twice adds nothing.
 */

export type ScheduledWork = {
  grantsChecked: number;
  remindersQueued: number;
  deliveredUsers: number;
};

const REMINDER_KEY = "appointment-reminder";

function queueAppointmentReminders(now: Date): number {
  const from = now.toISOString();
  const to = new Date(now.getTime() + 24 * 3600_000).toISOString();
  const rows = db
    .prepare("SELECT * FROM appointments WHERE status = 'scheduled' AND scheduled_for > ? AND scheduled_for <= ?")
    .all(from, to) as { id: number; patient_id: number; clinician_id: number | null; scheduled_for: string }[];
  let queued = 0;
  for (const a of rows) {
    const key = `${REMINDER_KEY}:${a.id}:24`;
    const patient = queueNotification({
      userId: a.patient_id,
      kind: "appointment",
      title: "Visit tomorrow",
      body: "A visit is scheduled in the next 24 hours. Open Prepare to check the summary.",
      link: `/prepare/preview?appt=${a.id}`,
      dedupeKey: key,
    });
    if (patient) queued++;
    if (a.clinician_id) {
      const clinician = queueNotification({
        userId: a.clinician_id,
        kind: "appointment",
        title: "Visit tomorrow",
        body: "A patient visit is scheduled in the next 24 hours.",
        link: `/clinician/patients/${a.patient_id}`,
        dedupeKey: `${key}:clinician`,
      });
      if (clinician) queued++;
    }
  }
  return queued;
}

export async function runScheduledWork(now = new Date()): Promise<ScheduledWork> {
  const patients = db
    .prepare("SELECT DISTINCT patient_id FROM share_grants WHERE revoked_at IS NULL")
    .all() as { patient_id: number }[];
  for (const p of patients) ensureGrantNotices(p.patient_id);

  const remindersQueued = queueAppointmentReminders(now);

  const users = db
    .prepare("SELECT DISTINCT user_id FROM notifications WHERE delivery_status = 'pending' LIMIT 50")
    .all() as { user_id: number }[];
  for (const u of users) await deliverPending(u.user_id, 10);

  return { grantsChecked: patients.length, remindersQueued, deliveredUsers: users.length };
}

let timer: ReturnType<typeof setInterval> | undefined;

/** Enabled by SCHEDULER_ENABLED=1; the interval is capped below one minute. */
export function startScheduler() {
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.SCHEDULER_ENABLED !== "1") return;
  const store = globalThis as unknown as { __tcScheduler?: boolean };
  if (store.__tcScheduler) return;
  store.__tcScheduler = true;
  const interval = Math.max(60_000, Number(process.env.SCHEDULER_INTERVAL_MS ?? 15 * 60_000));
  timer = setInterval(() => {
    void runScheduledWork().catch(() => {
      // A failed tick is retried on the next interval.
    });
  }, interval);
  timer.unref?.();
  void runScheduledWork().catch(() => {});
}

export function stopScheduler() {
  if (timer) clearInterval(timer);
  timer = undefined;
  (globalThis as unknown as { __tcScheduler?: boolean }).__tcScheduler = false;
}
