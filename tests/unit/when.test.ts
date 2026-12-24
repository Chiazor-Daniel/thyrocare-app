import { describe, expect, it } from "vitest";
import { fmtClock, fmtDate, fmtStamp } from "@/lib/when";

describe("dates on the patient's clock", () => {
  it("shows a 07:00 Berlin dose as 07:00 whatever clock the server runs on", () => {
    expect(fmtClock("2026-12-20T06:00:00.000Z", "Europe/Berlin")).toBe("07:00");
    expect(fmtStamp("2026-12-20T23:30:00.000Z", "Europe/Berlin")).toBe("21 Dec, 00:30");
  });
  it("never shifts a bare calendar date, even west of Greenwich", () => {
    expect(fmtDate("2026-11-28", "America/New_York")).toBe("28 Nov");
  });
});
