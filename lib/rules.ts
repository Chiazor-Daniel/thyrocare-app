import { db } from "./db";

export type Adherence = {
  taken: number;
  delayed: number;
  skipped: number;
  missed: number;
  unanswered: number;
  answered: number;
  total: number;
  /** Explicit responses only — unanswered is never added to missed. */
  rate: number | null;
};

/** Pure core of adherence so the invariants can be property-tested without a database. */
export function summariseStatuses(statuses: string[]): Adherence {
  const get = (k: string) => statuses.filter((s) => s === k).length;
  const taken = get("taken");
  const delayed = get("delayed");
  const skipped = get("skipped");
  const missed = get("missed");
  const unanswered = get("unanswered");
  const answered = taken + delayed + skipped + missed;
  return {
    taken,
    delayed,
    skipped,
    missed,
    unanswered,
    answered,
    total: answered + unanswered,
    rate: answered ? taken / answered : null,
  };
}

export function adherenceSummary(patientId: number, from: string, to: string): Adherence {
  const rows = db
    .prepare(
      `SELECT response_status FROM dose_events
       WHERE patient_id = ? AND scheduled_at >= ? AND scheduled_at < ?`
    )
    .all(patientId, from, to) as { response_status: string }[];
  return summariseStatuses(rows.map((r) => r.response_status));
}

export const STATUS_LABEL: Record<string, string> = {
  taken: "Taken",
  delayed: "Delayed",
  skipped: "Skipped",
  missed: "Missed",
  unanswered: "No response recorded",
  scheduled: "Upcoming",
};

/** An unanswered dose is not a missed one before its time arrives. */
export function displayStatus(status: string, scheduledAt: string | Date, now = new Date()) {
  if (status !== "unanswered") return status;
  const at = scheduledAt instanceof Date ? scheduledAt : new Date(scheduledAt);
  return at.getTime() > now.getTime() ? "scheduled" : status;
}
