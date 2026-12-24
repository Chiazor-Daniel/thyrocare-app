import { describe, expect, it } from "vitest";
import { healthTimeline } from "@/lib/timeline";
import { DAY, dosesBefore, nearestStop, rangeWord, stops, topSymptoms, wantsLog, weeklyDoses, type TimelineData } from "@/lib/timeline-view";

const base = Date.parse("2026-12-01T10:00:00Z");
const data: TimelineData = {
  tz: "Europe/Berlin",
  now: base,
  labs: [{ code: "TSH", unit: "mIU/L", refLow: 0.4, refHigh: 4, points: [{ t: base - 30 * DAY, value: 5, text: "5" }] }],
  doses: [
    { t: base - 1 * DAY, status: "taken" },
    { t: base - 2 * DAY, status: "unanswered" },
    { t: base - 3 * DAY, status: "skipped" },
    { t: base - 40 * DAY, status: "taken" },
  ],
  checkins: [{ t: base - 30 * DAY + 3600e3, note: null, flagged: false, items: [{ label: "Fatigue", severity: "Mild" }] }],
  changes: [],
};

describe("health timeline", () => {
  it("treats a lab and a check-in on the same day as one stop", () => {
    expect(stops(data, 0)).toHaveLength(1);
    expect(nearestStop([base - 9 * DAY, base], base - 2 * DAY)).toBe(1);
  });
  it("counts unanswered doses apart, never as missed", () => {
    expect(dosesBefore(data.doses, base)).toEqual({ total: 3, taken: 1, answered: 2, unanswered: 1 });
    expect(weeklyDoses(data.doses).reduce((n, w) => n + w.taken + w.other + w.unanswered, 0)).toBe(4);
  });
  it("names the range and ranks symptoms", () => {
    expect(rangeWord(5, 0.4, 4)).toBe("above range");
    expect(rangeWord(5, null, 4)).toBeNull();
    expect(topSymptoms(data.checkins)).toEqual(["Fatigue"]);
  });
  it("gives the demo patient a past, and hides labs when a grant leaves them out", () => {
    const mine = healthTimeline(1);
    expect(mine.checkins.length).toBeGreaterThan(8);
    expect(mine.labs.map((l) => l.code)).toContain("TSH");
    expect(mine.checkins.every((c, i, a) => i === 0 || a[i - 1]!.t <= c.t)).toBe(true);
    expect(healthTimeline(1, { labs: false }).labs).toEqual([]);
  });

  it("uses a log axis only for a TSH under the range", () => {
    expect(wantsLog("TSH", [0.02, 0.18], 0.4)).toBe(true);
    expect(wantsLog("TSH", [10.9, 3.2], 0.4)).toBe(false);
    expect(wantsLog("TSH", [0, 0.2], 0.4)).toBe(false);
    expect(wantsLog("FT4", [5, 8], 9)).toBe(false);
  });
});
