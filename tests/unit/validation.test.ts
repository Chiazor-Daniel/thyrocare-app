import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { assessRedFlags } from "@/lib/red-flags";
import {
  checkInSchema,
  doseSchema,
  grantSchema,
  labCorrectionSchema,
  parse,
  revokeSchema,
  setupSchema,
  signInSchema,
  demoSignInSchema,
  mfaCodeSchema,
  staffInviteSchema,
  staffStatusSchema,
  clinicSettingsSchema,
} from "@/lib/validation";

const item = (over: Record<string, unknown> = {}) => ({
  code: "fatigue",
  label: "Fatigue",
  severity: "Mild",
  onset: null,
  duration: null,
  trend: null,
  ...over,
});

describe("check-in validation", () => {
  it("accepts a symptom entry and applies defaults", () => {
    const ok = parse(checkInSchema, { items: [item()] });
    expect(ok).not.toBeNull();
    expect(ok).toMatchObject({ noneReported: false, note: "", context: "", acknowledged: false, medRelationship: null });
  });

  it("accepts the explicit 'none of these' path", () => {
    expect(parse(checkInSchema, { items: [], noneReported: true })).not.toBeNull();
  });

  it("rejects an empty check-in with no answer either way", () => {
    expect(parse(checkInSchema, { items: [] })).toBeNull();
  });

  it("rejects unknown severity, bad codes, too many items and oversized notes", () => {
    expect(parse(checkInSchema, { items: [item({ severity: "Extreme" })] })).toBeNull();
    expect(parse(checkInSchema, { items: [item({ code: "Chest Pain" })] })).toBeNull();
    expect(parse(checkInSchema, { items: Array.from({ length: 21 }, () => item()) })).toBeNull();
    expect(parse(checkInSchema, { items: [item()], note: "x".repeat(2001) })).toBeNull();
  });

  it("trims text and bounds context", () => {
    const ok = parse(checkInSchema, { items: [item({ label: "  Fatigue  " })], note: "  hello  ", context: "x".repeat(500) });
    expect(ok?.items[0]?.label).toBe("Fatigue");
    expect(ok?.note).toBe("hello");
    expect(parse(checkInSchema, { items: [item()], context: "x".repeat(501) })).toBeNull();
  });
});

describe("other schemas", () => {
  it("coerces ids from form strings and rejects zero/negatives", () => {
    expect(parse(demoSignInSchema, { user: "3" })?.user).toBe(3);
    expect(parse(demoSignInSchema, { user: "0" })).toBeNull();
    expect(parse(revokeSchema, { grantId: "abc" })).toBeNull();
  });

  it("normalises sign-in email and demands a password", () => {
    expect(parse(signInSchema, { email: "  Amara@Demo.Local ", password: "x" })?.email).toBe("amara@demo.local");
    expect(parse(signInSchema, { email: "not-an-email", password: "x" })).toBeNull();
    expect(parse(signInSchema, { email: "a@b.co", password: "" })).toBeNull();
    expect(parse(mfaCodeSchema, { code: "123 456" })).toBeNull();
    expect(parse(mfaCodeSchema, { code: "123456" })?.code).toBe("123456");
  });

  it("bounds share days and requires real booleans", () => {
    expect(parse(grantSchema, { clinician: "3", days: "7" })?.days).toBe(7);
    expect(parse(grantSchema, { clinician: "3", days: "0" })).toBeNull();
    expect(parse(grantSchema, { clinician: "3", days: "91" })).toBeNull();
    expect(parse(grantSchema, { clinician: "3", labs: "true" })).toBeNull();
  });

  it("requires consent in setup and a real dose status", () => {
    expect(parse(setupSchema, { condition: "hypo", timezone: "Africa/Lagos", dateOfBirth: "", consent: true })).not.toBeNull();
    expect(parse(setupSchema, { condition: "hypo", timezone: "Africa/Lagos", dateOfBirth: "", consent: false })).toBeNull();
    expect(parse(doseSchema, { eventId: "1", status: "maybe" })).toBeNull();
  });

  it("requires a numeric lab correction", () => {
    expect(parse(labCorrectionSchema, { reportId: "1", code: "TSH", value: "3.4" })).not.toBeNull();
    expect(parse(labCorrectionSchema, { reportId: "1", code: "TSH", value: "three" })).toBeNull();
  });
});

describe("clinic administration validation", () => {
  it("normalises a staff invitation and defaults the title", () => {
    expect(parse(staffInviteSchema, { displayName: " Dr Wale ", email: " WALE@Demo.Local " })).toEqual({
      displayName: "Dr Wale",
      email: "wale@demo.local",
      title: "",
    });
    expect(parse(staffInviteSchema, { displayName: "", email: "wale@demo.local" })).toBeNull();
    expect(parse(staffInviteSchema, { displayName: "Dr Wale", email: "not-an-email" })).toBeNull();
  });

  it("only accepts active or suspended staff status", () => {
    expect(parse(staffStatusSchema, { userId: "3", status: "suspended" })).toEqual({ userId: 3, status: "suspended" });
    expect(parse(staffStatusSchema, { userId: 3, status: "deleted" })).toBeNull();
  });

  it("requires a clinic name from the allowed time zones", () => {
    expect(parse(clinicSettingsSchema, { name: " Lagos Endocrine ", timezone: "Africa/Lagos" })).toEqual({
      name: "Lagos Endocrine",
      timezone: "Africa/Lagos",
    });
    expect(parse(clinicSettingsSchema, { name: "", timezone: "Africa/Lagos" })).toBeNull();
    expect(parse(clinicSettingsSchema, { name: "Clinic", timezone: "Mars/Olympus" })).toBeNull();
  });
});

describe("hostile input never throws", () => {
  it("parse returns null or validated data for arbitrary payloads", () => {
    fc.assert(
      fc.property(fc.anything(), (value) => {
        expect(() => parse(checkInSchema, value)).not.toThrow();
        expect(() => parse(grantSchema, value)).not.toThrow();
        expect(() => parse(labCorrectionSchema, value)).not.toThrow();
      })
    );
  });

  it("red-flag screening stays total on arbitrary text", () => {
    fc.assert(
      fc.property(fc.string(), fc.array(fc.string(), { maxLength: 20 }), fc.option(fc.string(), { nil: null }), (text, codes, medication) => {
        const r = assessRedFlags({ text, codes, medication });
        expect(["none", "urgent", "emergency"]).toContain(r.level);
        expect(r.matches.length > 0).toBe(r.level !== "none");
        return true;
      })
    );
  });
});
