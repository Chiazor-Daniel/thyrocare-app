import { describe, expect, it } from "vitest";
import { SEVERITIES, SYMPTOMS, symptomLabel } from "@/lib/symptoms";

describe("symptom catalogue", () => {
  it("resolves known codes and echoes unknown ones", () => {
    expect(symptomLabel("fatigue")).toBe("Fatigue");
    expect(symptomLabel("not_a_code")).toBe("not_a_code");
  });

  it("has unique codes and all three severities", () => {
    const codes = SYMPTOMS.map((s) => s.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(SEVERITIES).toEqual(["Mild", "Moderate", "Severe"]);
  });
});
