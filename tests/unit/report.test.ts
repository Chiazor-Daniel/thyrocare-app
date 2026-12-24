import { describe, expect, it } from "vitest";
import { buildReportPdf } from "@/lib/report";

describe("PDF visit summary", () => {
  it("builds a real PDF for the demo patient", async () => {
    const pdf = await buildReportPdf({ id: 1, display_name: "Emma Clarke" }, 90);
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(1500);
  });

  it("still builds when the patient has no records", async () => {
    const pdf = await buildReportPdf({ id: 999, display_name: "No Records" }, 30);
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });

  it("leaves out what the patient left out", async () => {
    const all = await buildReportPdf({ id: 1, display_name: "Emma Clarke" }, 365);
    const noLabs = await buildReportPdf({ id: 1, display_name: "Emma Clarke" }, 365, ["symptoms", "doses"]);
    expect(noLabs.length).toBeLessThan(all.length);
  });
});
