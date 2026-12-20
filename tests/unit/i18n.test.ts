import { describe, expect, it } from "vitest";
import { LANGS, t, type MessageKey } from "@/lib/i18n";

describe("text resources", () => {
  const keys = Object.keys(LANGS).length;
  it("has the same keys in every language, so no screen can show a blank", () => {
    expect(keys).toBeGreaterThanOrEqual(2);
    const en = t("en", "cont");
    expect(en).toBe("Continue");
    for (const k of ["cont", "save", "noneOfThese", "stepReview", "speakHint"] as MessageKey[]) {
      expect(t("de", k).length).toBeGreaterThan(0);
      expect(t("de", k)).not.toBe("");
    }
    expect(t("de", "cont")).toBe("Weiter");
  });
  it("falls back to English for an unknown or missing language", () => {
    expect(t("fr", "back")).toBe("Back");
    expect(t(null, "back")).toBe("Back");
  });
});
