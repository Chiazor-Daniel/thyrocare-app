import { describe, expect, it } from "vitest";
import { RED_FLAGS, assessRedFlags, normalise } from "@/lib/red-flags";

describe("red-flag screening", () => {
  it("is silent when nothing matches", () => {
    expect(assessRedFlags({ codes: ["fatigue"], text: "tired after work", medication: "Levothyroxine 50 mcg" })).toEqual({
      level: "none",
      matches: [],
    });
  });

  it("flags emergency symptoms for every patient, even without medication", () => {
    const r = assessRedFlags({ codes: ["chest_pain"], text: null, medication: null });
    expect(r.level).toBe("emergency");
    expect(r.matches.map((m) => m.id)).toEqual(["chest_pain"]);
  });

  it("finds emergency symptoms in free text and punctuation", () => {
    expect(assessRedFlags({ text: "I fainted at the bus stop." }).level).toBe("emergency");
    expect(assessRedFlags({ text: "Chest-pain, then dizzy" }).level).toBe("emergency");
  });

  it("keeps antithyroid warnings quiet for patients on levothyroxine", () => {
    expect(assessRedFlags({ codes: ["fever", "sore_throat"], medication: "Levothyroxine 50 mcg" }).level).toBe("none");
  });

  it("raises the antithyroid warning for methimazole, carbimazole and PTU", () => {
    for (const medication of ["Methimazole 10 mg", "carbimazole", "Propylthiouracil", "PTU 50mg"]) {
      expect(assessRedFlags({ codes: ["fever"], medication }).level).toBe("urgent");
    }
  });

  it("lets an emergency outrank an urgent match", () => {
    const r = assessRedFlags({ codes: ["fever", "breathlessness"], medication: "Methimazole" });
    expect(r.level).toBe("emergency");
    expect(r.matches.map((m) => m.id).sort()).toEqual(["breathlessness", "fever"]);
  });

  it("does not match partial words (sore throat is not a sore knee)", () => {
    expect(assessRedFlags({ text: "my knee is sore and my throat feels fine", medication: "Methimazole" }).level).toBe("none");
  });

  it("is total on hostile input", () => {
    expect(() => assessRedFlags({ codes: [""], text: "\u0000\u0001", medication: "" })).not.toThrow();
    expect(assessRedFlags({ text: undefined }).level).toBe("none");
  });

  it("normalise collapses punctuation and whitespace", () => {
    expect(normalise("  Chest---PAIN!! ")).toBe("chest pain");
  });

  it("keeps every catalogue entry consistent", () => {
    for (const f of RED_FLAGS) {
      expect(f.codes.length).toBeGreaterThan(0);
      expect(f.terms.length).toBeGreaterThan(0);
      expect(f.advice.length).toBeGreaterThan(20);
    }
  });
});
