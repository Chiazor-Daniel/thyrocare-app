/** Pure shaping for the health timeline: no database, safe in the browser. */
export type TimelineLab = {
  code: string;
  unit: string;
  refLow: number | null;
  refHigh: number | null;
  points: { t: number; value: number; text: string }[];
};
export type TimelineDose = { t: number; status: string };
export type TimelineCheckin = {
  t: number;
  note: string | null;
  flagged: boolean;
  items: { label: string; severity: string | null }[];
};
export type TimelineData = {
  tz: string;
  now: number;
  labs: TimelineLab[];
  doses: TimelineDose[];
  checkins: TimelineCheckin[];
  /** Points where the prescription schedule changed. */
  changes: { t: number; label: string }[];
};

export const DAY = 864e5;
export const LEVEL: Record<string, number> = { Mild: 1, Moderate: 2, Severe: 3 };

/** The moments worth stopping at, oldest first. A lab sample and a check-in on one day are one stop. */
export function stops(data: TimelineData, from: number): number[] {
  const all = [
    ...data.labs.flatMap((l) => l.points.map((p) => p.t)),
    ...data.checkins.map((c) => c.t),
    ...data.changes.map((c) => c.t),
  ]
    .filter((t) => t >= from)
    .sort((a, b) => a - b);
  return all.filter((t, i) => i === 0 || t - all[i - 1]! > DAY / 2);
}

export const near = (a: number, b: number) => Math.abs(a - b) <= DAY / 2;

export function nearestStop(list: number[], t: number): number {
  let best = 0;
  list.forEach((s, i) => {
    if (Math.abs(s - t) < Math.abs(list[best]! - t)) best = i;
  });
  return best;
}

/** Dose answers in the days before a moment. Unanswered doses are counted apart, never as missed. */
export function dosesBefore(doses: TimelineDose[], t: number, days = 14) {
  const span = doses.filter((d) => d.t < t && d.t >= t - days * DAY);
  const answered = span.filter((d) => d.status !== "unanswered" && d.status !== "scheduled");
  return {
    total: span.length,
    taken: answered.filter((d) => d.status === "taken" || d.status === "delayed").length,
    answered: answered.length,
    unanswered: span.length - answered.length,
  };
}

/** Whole weeks, for ranges where one bar per day would be thinner than a hairline. */
export function weeklyDoses(doses: TimelineDose[]) {
  const weeks = new Map<number, { t: number; taken: number; other: number; unanswered: number }>();
  for (const d of doses) {
    if (d.status === "scheduled") continue;
    const start = Math.floor(d.t / (7 * DAY)) * 7 * DAY;
    const w = weeks.get(start) ?? { t: start, taken: 0, other: 0, unanswered: 0 };
    if (d.status === "taken" || d.status === "delayed") w.taken++;
    else if (d.status === "unanswered") w.unanswered++;
    else w.other++;
    weeks.set(start, w);
  }
  return [...weeks.values()].sort((a, b) => a.t - b.t);
}

/** The symptoms reported most, so the pattern rows stay few. */
export function topSymptoms(checkins: TimelineCheckin[], limit = 5): string[] {
  const n = new Map<string, number>();
  for (const c of checkins) for (const i of c.items) n.set(i.label, (n.get(i.label) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([l]) => l);
}

export function rangeWord(value: number, low: number | null, high: number | null) {
  if (low === null || high === null) return null;
  return value < low ? "below range" : value > high ? "above range" : "in range";
}

/**
 * TSH moves by multiples: 0.02 to 0.18 is a real recovery that a linear axis draws as a flat line.
 * Values under the range get a log axis, as laboratories chart them; everything else stays linear.
 */
export function wantsLog(code: string, values: number[], low: number | null) {
  const min = Math.min(...values);
  return code === "TSH" && low !== null && low > 0 && min > 0 && min < low;
}
