import { describe, expect, it } from "vitest";
import { rangeState } from "@/components/RangeBar";

describe("rangeState", () => {
  it("places a value against its reference range", () => {
    expect(rangeState(3.2, 0.4, 4.0)).toBe("ok");
    expect(rangeState(0.4, 0.4, 4.0)).toBe("ok");
    expect(rangeState(4.0, 0.4, 4.0)).toBe("ok");
    expect(rangeState(0.18, 0.4, 4.0)).toBe("low");
    expect(rangeState(9.8, 0.4, 4.0)).toBe("high");
  });

  it("says nothing when there is no range", () => {
    expect(rangeState(3.2, null, null)).toBeNull();
  });

  it("handles a one-sided range", () => {
    expect(rangeState(5, null, 4)).toBe("high");
    expect(rangeState(2, null, 4)).toBe("ok");
  });
});
