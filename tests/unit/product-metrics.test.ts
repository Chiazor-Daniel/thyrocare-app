import { describe, expect, it } from "vitest";
import { productMetrics, renderProductMetrics } from "@/lib/product-metrics";

describe("product metrics", () => {
  it("keeps every ratio in range and consistent", () => {
    const m = productMetrics();
    expect(m.activePatients).toBeGreaterThan(0);
    for (const v of [
      m.checkinCompletionRate,
      m.medicationResponseRate,
      m.unansweredReminderRate,
      m.labRecordCompleteness,
    ]) {
      expect(v === null || (v >= 0 && v <= 1)).toBe(true);
    }
    expect(m.medicationResponseRate ?? 0).toBeCloseTo(1 - (m.unansweredReminderRate ?? 0), 5);
  });

  it("renders Prometheus gauges", () => {
    const text = renderProductMetrics();
    expect(text).toContain("thyrocare_product_medication_response_ratio");
    expect(text).toContain("# TYPE thyrocare_product_checkin_completion_ratio gauge");
    expect(text).not.toContain("patient_id=");
  });
});
