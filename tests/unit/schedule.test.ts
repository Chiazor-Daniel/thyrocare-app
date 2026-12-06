import { describe, expect, it } from "vitest";
import { doseInstantOn, formatCountdown, isQuietMinutes, nextDoseAt } from "@/lib/schedule";

describe("nextDoseAt", () => {
  it("finds the next time later today", () => {
    const now = new Date("2026-12-06T05:00:00Z"); // 06:00 in Lagos
    const next = nextDoseAt(["19:00", "07:00"], "Africa/Lagos", now);
    expect(next?.hhmm).toBe("07:00");
    expect(next?.minutesUntil).toBe(60);
    expect(next?.quiet).toBe(false);
  });

  it("rolls to tomorrow after the last dose", () => {
    const now = new Date("2026-12-06T18:30:00Z"); // 19:30 in Lagos
    const next = nextDoseAt(["07:00", "19:00"], "Africa/Lagos", now);
    expect(next?.hhmm).toBe("07:00");
    expect(next?.at.toISOString()).toBe("2026-12-07T06:00:00.000Z");
  });

  it("respects the patient timezone", () => {
    const now = new Date("2026-12-06T06:30:00Z"); // 06:30 in London (GMT)
    const next = nextDoseAt(["07:00"], "Europe/London", now);
    expect(next?.minutesUntil).toBe(30);
  });

  it("marks a dose scheduled inside quiet hours", () => {
    const now = new Date("2026-12-06T19:00:00Z"); // 20:00 in Lagos
    expect(nextDoseAt(["22:00"], "Africa/Lagos", now)?.quiet).toBe(true);
  });

  it("ignores bad times and returns null when none are usable", () => {
    expect(nextDoseAt(["nope", "25:00"], "Africa/Lagos")).toBeNull();
    expect(nextDoseAt([], "Africa/Lagos")).toBeNull();
  });
});

describe("doseInstantOn", () => {
  it("resolves a local time in the patient zone", () => {
    expect(doseInstantOn("2026-12-06", "07:00", "Africa/Lagos")?.toISOString()).toBe("2026-12-06T06:00:00.000Z");
    expect(doseInstantOn("2026-12-06", "07:00", "Europe/London")?.toISOString()).toBe("2026-12-06T07:00:00.000Z");
  });

  it("rejects a malformed date or time", () => {
    expect(doseInstantOn("6 Dec", "07:00", "Africa/Lagos")).toBeNull();
    expect(doseInstantOn("2026-12-06", "25:00", "Africa/Lagos")).toBeNull();
  });
});

describe("isQuietMinutes", () => {
  it("spans 21:00 to 07:00", () => {
    expect(isQuietMinutes(21 * 60)).toBe(true);
    expect(isQuietMinutes(23 * 60)).toBe(true);
    expect(isQuietMinutes(6 * 60 + 59)).toBe(true);
    expect(isQuietMinutes(7 * 60)).toBe(false);
    expect(isQuietMinutes(14 * 60)).toBe(false);
  });
});

describe("formatCountdown", () => {
  it("uses hours and minutes", () => {
    expect(formatCountdown(0)).toBe("due now");
    expect(formatCountdown(20)).toBe("in 20 m");
    expect(formatCountdown(180)).toBe("in 3 h");
    expect(formatCountdown(200)).toBe("in 3 h 20 m");
  });
});
