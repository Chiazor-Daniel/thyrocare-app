import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { summariseStatuses } from "@/lib/rules";

const status = fc.constantFrom("taken", "delayed", "skipped", "missed", "unanswered");

describe("adherence invariants", () => {
  it("counts every row exactly once and never hides unanswered doses", () => {
    fc.assert(
      fc.property(fc.array(status, { maxLength: 50 }), (statuses) => {
        const a = summariseStatuses(statuses);
        expect(a.total).toBe(statuses.length);
        expect(a.answered).toBe(a.total - a.unanswered);
        expect(a.answered).toBe(a.taken + a.delayed + a.skipped + a.missed);
        expect(a.rate === null || (a.rate >= 0 && a.rate <= 1)).toBe(true);
        expect(a.rate === null).toBe(a.answered === 0);
        return true;
      })
    );
  });

  it("treats an empty day as unknown, not zero percent", () => {
    expect(summariseStatuses([])).toMatchObject({ total: 0, answered: 0, rate: null });
  });

  it("rates only explicit responses", () => {
    expect(summariseStatuses(["taken", "taken", "unanswered"]).rate).toBe(1);
    expect(summariseStatuses(["taken", "missed"]).rate).toBe(0.5);
  });
});
