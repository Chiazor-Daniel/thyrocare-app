import { z } from "zod";
import { SEVERITIES } from "@/lib/symptoms";

export const ONSET_CHOICES = ["Today", "This week", "Over 2 weeks"] as const;

export type VoiceSuggestion = {
  symptoms: { code: string; severity: string | null; onset: string | null }[];
  other: string | null;
};

const modelSchema = z.object({
  symptoms: z
    .array(z.object({ code: z.string(), severity: z.string().nullish(), onset: z.string().nullish() }))
    .max(12)
    .default([]),
  other: z.string().nullish(),
});

/** Keeps only catalogue codes and the app's own severity/onset words; anything else is dropped. */
export function normaliseSuggestion(raw: unknown, allowed: string[]): VoiceSuggestion | null {
  const parsed = modelSchema.safeParse(raw);
  if (!parsed.success) return null;
  const seen = new Set<string>();
  const symptoms: VoiceSuggestion["symptoms"] = [];
  for (const s of parsed.data.symptoms) {
    if (!allowed.includes(s.code) || seen.has(s.code)) continue;
    seen.add(s.code);
    symptoms.push({
      code: s.code,
      severity: (SEVERITIES as readonly string[]).includes(s.severity ?? "") ? (s.severity as string) : null,
      onset: (ONSET_CHOICES as readonly string[]).includes(s.onset ?? "") ? (s.onset as string) : null,
    });
  }
  const said = parsed.data.other?.trim().slice(0, 80);
  const other = said ? said[0]!.toUpperCase() + said.slice(1) : null;
  return { symptoms, other };
}

/** Pulls the JSON object out of a model reply that may wrap it in prose or a code fence. */
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

const KEYWORDS: Record<string, string[]> = {
  fatigue: ["tired", "fatigue", "exhaust", "no energy"],
  low_mood: ["low mood", "feeling low", "sad", "depress"],
  cold_intolerance: ["cold"],
  weight_gain: ["weight gain", "gained weight", "putting on weight"],
  constipation: ["constipat"],
  dry_skin: ["dry skin"],
  hair_loss: ["hair loss", "hair falling", "losing hair"],
  slow_thinking: ["brain fog", "can't concentrate", "cannot concentrate", "slow thinking"],
  muscle_aches: ["muscle ache", "muscle pain", "cramp"],
  palpitations: ["palpitation", "racing heart", "heart racing", "heart is racing"],
  heat_intolerance: ["feeling hot", "too hot", "heat"],
  weight_loss: ["weight loss", "lost weight", "losing weight"],
  tremor: ["shaky", "shaking", "tremor", "trembling"],
  anxiety: ["anxious", "anxiety", "nervous"],
  insomnia: ["can't sleep", "cannot sleep", "trouble sleeping", "insomnia"],
  frequent_bowel: ["diarrhoea", "diarrhea", "frequent bowel"],
  sweating: ["sweat"],
  irritability: ["irritable", "irritability", "short-tempered"],
  fever: ["fever", "temperature"],
  sore_throat: ["sore throat"],
  mouth_ulcers: ["mouth ulcer"],
  jaundice: ["yellow eyes", "yellow skin", "jaundice"],
  dark_urine: ["dark urine"],
  chest_pain: ["chest pain"],
  fainting: ["faint", "passed out", "blacked out"],
  breathlessness: ["breathless", "short of breath", "can't breathe", "cannot breathe"],
};

/** Plain keyword match, used when the AI helper is off. Never guesses a severity. */
export function suggestByKeywords(text: string, allowed: string[]): VoiceSuggestion {
  const t = text.toLowerCase();
  const symptoms = allowed
    .filter((code) => KEYWORDS[code]?.some((k) => t.includes(k)))
    .map((code) => ({ code, severity: null, onset: null }));
  return { symptoms, other: null };
}

/** Severity is the patient's own choice: keep a model-suggested one only if they said that word. */
export function groundSeverity(s: VoiceSuggestion, transcript: string): VoiceSuggestion {
  const said = transcript.toLowerCase();
  return {
    ...s,
    symptoms: s.symptoms.map((x) => (x.severity && !said.includes(x.severity.toLowerCase()) ? { ...x, severity: null } : x)),
  };
}
