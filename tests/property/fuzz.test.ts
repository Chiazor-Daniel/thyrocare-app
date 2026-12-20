import fc from "fast-check";
import { describe, expect, it } from "vitest";
import * as v from "@/lib/validation";
import { assessRedFlags } from "@/lib/red-flags";
import { sniffLabFile } from "@/lib/upload-sniff";
import { validateResource } from "@/lib/fhir/validate";
import { extractJson, groundSeverity, normaliseSuggestion, suggestByKeywords } from "@/lib/voice";
import { screenAi } from "@/lib/ai";
import { snoozeView } from "@/lib/schedule";

// Fuzzing: hostile, malformed and random input must be rejected or handled, never throw.
const RUNS = { numRuns: 300 };
const anything = fc.anything({ withNullPrototype: true, withBigInt: false });

describe("fuzz: every input boundary survives arbitrary data", () => {
  it("zod schemas return a result for any value", () => {
    const schemas = Object.entries(v).filter(([name]) => name.endsWith("Schema")) as [string, { safeParse: (x: unknown) => unknown }][];
    expect(schemas.length).toBeGreaterThan(15);
    fc.assert(fc.property(anything, (input) => schemas.every(([, s]) => typeof s.safeParse(input) === "object")), RUNS);
  });

  it("the check-in schema never accepts a severity outside the three the patient can pick", () => {
    fc.assert(
      fc.property(fc.string(), (sev) => {
        const r = v.checkInSchema.safeParse({ items: [{ code: "fatigue", label: "Fatigue", severity: sev }], noneReported: false });
        if (r.success) expect(["Mild", "Moderate", "Severe"]).toContain(r.data.items[0].severity);
      }),
      RUNS
    );
  });

  it("red-flag screening handles any text and any codes", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary" }), fc.array(fc.string()), fc.option(fc.string()), (text, codes, med) => {
        const r = assessRedFlags({ text, codes, medication: med });
        expect(["none", "urgent", "emergency"]).toContain(r.level);
      }),
      RUNS
    );
  });

  it("upload sniffing accepts only png, jpeg or pdf for any bytes", () => {
    fc.assert(fc.property(fc.uint8Array({ maxLength: 64 }), (bytes) => [null, "image/png", "image/jpeg", "application/pdf"].includes(sniffLabFile(Buffer.from(bytes)))), RUNS);
  });

  it("FHIR validation reports problems instead of throwing", () => {
    fc.assert(
      fc.property(fc.constantFrom("Patient", "Observation", "DiagnosticReport", "MedicationRequest", "MedicationAdministration"), anything, (kind, res) => {
        expect(Array.isArray(validateResource(kind as never, res))).toBe(true);
      }),
      RUNS
    );
  });

  it("voice parsing never throws, and only ever yields catalogue codes and the app's own words", () => {
    const allowed = ["fatigue", "tremor"];
    fc.assert(
      fc.property(fc.string(), anything, fc.string(), (text, raw, spoken) => {
        extractJson(text);
        const s = normaliseSuggestion(raw, allowed);
        if (s) {
          for (const x of s.symptoms) {
            expect(allowed).toContain(x.code);
            expect([null, "Mild", "Moderate", "Severe"]).toContain(x.severity);
          }
          groundSeverity(s, spoken);
        }
        suggestByKeywords(spoken, allowed);
      }),
      RUNS
    );
  });

  it("a severity survives grounding only when the patient said it", () => {
    fc.assert(
      fc.property(fc.constantFrom("Mild", "Moderate", "Severe"), fc.string(), (sev, said) => {
        const g = groundSeverity({ symptoms: [{ code: "fatigue", severity: sev, onset: null }], other: null }, said);
        if (g.symptoms[0].severity) expect(said.toLowerCase()).toContain(sev.toLowerCase());
      }),
      RUNS
    );
  });

  it("the AI safety screen and the snooze view accept any string", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary" }), fc.option(fc.string()), (text, when) => {
        screenAi(text);
        snoozeView(when, "Africa/Lagos", 0);
      }),
      RUNS
    );
  });
});
