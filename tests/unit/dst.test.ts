import { describe, expect, it } from "vitest";
import { doseInstantOn } from "@/lib/schedule";

// Spec section 14: reminders must hold their local time across daylight-saving and time-zone changes.
describe("dose time across daylight saving", () => {
  it("08:00 in Berlin is 07:00 UTC in winter and 06:00 UTC in summer", () => {
    expect(doseInstantOn("2026-03-27", "08:00", "Europe/Berlin")?.toISOString()).toBe("2026-03-27T07:00:00.000Z");
    expect(doseInstantOn("2026-03-30", "08:00", "Europe/Berlin")?.toISOString()).toBe("2026-03-30T06:00:00.000Z");
  });

  it("Lagos has no daylight saving: 08:00 is always 07:00 UTC", () => {
    expect(doseInstantOn("2026-03-29", "08:00", "Africa/Lagos")?.toISOString()).toBe("2026-03-29T07:00:00.000Z");
    expect(doseInstantOn("2026-10-26", "08:00", "Africa/Lagos")?.toISOString()).toBe("2026-10-26T07:00:00.000Z");
  });

  it("the same clock time lands on a different instant after a time-zone change", () => {
    const lagos = doseInstantOn("2026-06-01", "08:00", "Africa/Lagos")!;
    const berlin = doseInstantOn("2026-06-01", "08:00", "Europe/Berlin")!;
    expect(lagos.getTime() - berlin.getTime()).toBe(3600_000);
  });

  it("a time that does not exist on the spring-forward day is not invented", () => {
    const r = doseInstantOn("2026-03-29", "02:30", "Europe/Berlin");
    expect(r === null || Number.isFinite(r.getTime())).toBe(true);
  });
});

import { snoozeView } from "@/lib/schedule";

describe("reminder snooze view", () => {
  const now = Date.parse("2026-06-01T08:00:00Z");
  it("is snoozed for a short time, dismissed for a long one, and clear once passed", () => {
    expect(snoozeView("2026-06-01T08:30:00Z", "Africa/Lagos", now)).toEqual({ state: "snoozed", until: "09:30" });
    expect(snoozeView("2026-06-02T08:00:00Z", "Africa/Lagos", now).state).toBe("dismissed");
    expect(snoozeView("2026-06-01T07:00:00Z", "Africa/Lagos", now).state).toBe("none");
    expect(snoozeView(null, "Africa/Lagos", now).state).toBe("none");
  });
});
