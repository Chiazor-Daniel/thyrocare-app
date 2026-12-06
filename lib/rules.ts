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

export function adherenceSummary(patientId: number, from: string, to: string): Adherence {
  const rows = db
    .prepare(
      `SELECT response_status AS s, count(*) AS c
       FROM dose_events WHERE patient_id = ? AND scheduled_at >= ? AND scheduled_at < ?
       GROUP BY response_status`
    )
    .all(patientId, from, to) as { s: string; c: number }[];
  const get = (k: string) => rows.find((r) => r.s === k)?.c ?? 0;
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

export const STATUS_LABEL: Record<string, string> = {
  taken: "Taken",
  delayed: "Delayed",
  skipped: "Skipped",
  missed: "Missed",
  unanswered: "No response recorded",
};
