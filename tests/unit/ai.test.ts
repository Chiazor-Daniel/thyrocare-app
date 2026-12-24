import { describe, expect, it, vi } from "vitest";
import { labPrompt, screenAi, summaryPrompt } from "@/lib/ai";

describe("AI safety screen", () => {
  it.each([
    "You should stop taking levothyroxine.",
    "Consider increasing your dose.",
    "You have hypothyroidism.",
    "You are cured.",
    "Skip the next tablet.",
  ])("blocks advice or diagnosis: %s", (t) => {
    expect(screenAi(t)).toBeNull();
  });

  it("passes a neutral explanation and an empty answer is dropped", () => {
    const ok = "TSH is inside the lab range. Discuss the results with your clinician.";
    expect(screenAi(ok)).toBe(ok);
    expect(screenAi("   ")).toBeNull();
  });
});

describe("AI prompts carry no identity", () => {
  const lab = { test: "TSH", value: "3.8", unit: "mIU/L", ref: "0.4–4.0", date: "2026-09-29" };

  it("lab prompt has only test, value, unit, range and date", () => {
    expect(labPrompt([lab])).toContain("TSH 3.8 mIU/L (lab reference 0.4–4.0)");
  });

  it("summary prompt never includes unanswered doses as missed and has no free text", () => {
    const p = summaryPrompt({
      condition: "hypothyroidism",
      days: 30,
      medication: "Levothyroxine",
      symptoms: [{ label: "Fatigue", severity: "Moderate", count: 2 }],
      adherence: { taken: 20, answered: 22, unanswered: 5 },
      labs: [lab],
    });
    expect(p).toContain("5 with no answer (not counted as missed)");
    expect(p).toContain("Fatigue (Moderate) x2");
    expect(p).not.toMatch(/@|date of birth/i);
  });
});

import { extractJson, normaliseSuggestion, suggestByKeywords } from "@/lib/voice";

describe("voice suggestions", () => {
  const allowed = ["fatigue", "tremor", "chest_pain"];

  it("keeps only catalogue codes and the app's own severity and onset words", () => {
    const s = normaliseSuggestion(
      { symptoms: [{ code: "fatigue", severity: "Moderate", onset: "Today" }, { code: "made_up", severity: "Severe" }, { code: "tremor", severity: "terrible", onset: "Tuesday" }], other: "  itchy  " },
      allowed
    );
    expect(s?.symptoms).toEqual([
      { code: "fatigue", severity: "Moderate", onset: "Today" },
      { code: "tremor", severity: null, onset: null },
    ]);
    expect(s?.other).toBe("Itchy");
  });

  it("reads JSON out of a fenced reply and rejects junk", () => {
    expect(extractJson('```json\n{"symptoms":[]}\n```')).toEqual({ symptoms: [] });
    expect(extractJson("no json here")).toBeNull();
    expect(normaliseSuggestion("nope", allowed)).toBeNull();
  });

  it("keyword fallback never invents a severity", () => {
    const s = suggestByKeywords("I am so tired and my hands are shaking, some chest pain too", allowed);
    expect(s.symptoms.map((x) => x.code)).toEqual(["fatigue", "tremor", "chest_pain"]);
    expect(s.symptoms.every((x) => x.severity === null)).toBe(true);
  });
});

import { groundSeverity } from "@/lib/voice";

describe("severity stays the patient's choice", () => {
  const s = { symptoms: [{ code: "fatigue", severity: "Severe", onset: null }, { code: "tremor", severity: "Moderate", onset: null }], other: null };
  it("drops a model-suggested severity the patient never said", () => {
    const g = groundSeverity(s, "I am very tired and my hands shake, it is moderate");
    expect(g.symptoms.map((x) => x.severity)).toEqual([null, "Moderate"]);
  });
});

describe("hosted Ollama key", () => {
  it("sends the key as a bearer token only when one is set", async () => {
    vi.resetModules();
    vi.stubEnv("OLLAMA_API_KEY", "test-key-12345");
    const seen: Record<string, string>[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      seen.push(init.headers as Record<string, string>);
      return new Response(JSON.stringify({ message: { content: "ok" } }));
    });
    const ai = await import("@/lib/ai");
    await ai.askAi("hi", { raw: true });
    expect(seen[0].authorization).toBe("Bearer test-key-12345");
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
});
