/**
 * Red-flag screening for check-ins. Pure and shared by the client wizard (to
 * interrupt before saving) and the server action (which is authoritative).
 *
 * The urgent group is specific to antithyroid drugs (methimazole, carbimazole,
 * propylthiouracil): fever, sore throat or mouth ulcers can be the first sign
 * of agranulocytosis. Emergency symptoms apply to every patient.
 */

export type RedFlagLevel = "none" | "urgent" | "emergency";

export type RedFlag = {
  id: string;
  level: "urgent" | "emergency";
  codes: string[];
  terms: string[];
  label: string;
  advice: string;
};

/** Matches the medication names whose label carries the agranulocytosis warning. */
export const ANTITHYROID = /\b(methimazole|thiamazole|carbimazole|propylthiouracil|ptu)\b/i;

export const RED_FLAGS: RedFlag[] = [
  {
    id: "chest_pain",
    level: "emergency",
    codes: ["chest_pain"],
    terms: ["chest pain", "crushing chest", "pressure in my chest", "pain in my chest"],
    label: "Chest pain",
    advice: "Call emergency services now. Do not wait for a reply here.",
  },
  {
    id: "fainting",
    level: "emergency",
    codes: ["fainting"],
    terms: ["fainted", "passed out", "lost consciousness", "blacked out", "collapsed"],
    label: "Fainting or loss of consciousness",
    advice: "Call emergency services now. Do not wait for a reply here.",
  },
  {
    id: "breathlessness",
    level: "emergency",
    codes: ["breathlessness"],
    terms: ["can't breathe", "cannot breathe", "severe breathlessness", "short of breath at rest", "struggling to breathe"],
    label: "Severe breathlessness",
    advice: "Call emergency services now. Do not wait for a reply here.",
  },
  {
    id: "fever",
    level: "urgent",
    codes: ["fever"],
    terms: ["fever", "high temperature", "burning up"],
    label: "Fever while on an antithyroid medicine",
    advice: "Contact your clinician today for a blood count before taking the next dose. If it is an emergency, call emergency services.",
  },
  {
    id: "sore_throat",
    level: "urgent",
    codes: ["sore_throat"],
    terms: ["sore throat", "painful swallowing", "pain when swallowing"],
    label: "Sore throat while on an antithyroid medicine",
    advice: "Contact your clinician today for a blood count before taking the next dose. If it is an emergency, call emergency services.",
  },
  {
    id: "mouth_ulcers",
    level: "urgent",
    codes: ["mouth_ulcers"],
    terms: ["mouth ulcer", "mouth ulcers", "mouth sore", "ulcers in my mouth"],
    label: "Mouth ulcers while on an antithyroid medicine",
    advice: "Contact your clinician today for a blood count before taking the next dose. If it is an emergency, call emergency services.",
  },
  {
    id: "jaundice",
    level: "urgent",
    codes: ["jaundice"],
    terms: ["yellow eyes", "yellow skin", "jaundice"],
    label: "Yellowing of skin or eyes",
    advice: "Contact your clinician today. Stop and ask before the next dose if you feel unwell.",
  },
  {
    id: "dark_urine",
    level: "urgent",
    codes: ["dark_urine"],
    terms: ["dark urine", "brown urine", "tea-coloured urine", "tea colored urine"],
    label: "Dark urine",
    advice: "Contact your clinician today. Stop and ask before the next dose if you feel unwell.",
  },
];

export function normalise(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function assessRedFlags(input: {
  codes?: readonly string[];
  text?: string | null;
  medication?: string | null;
}): { level: RedFlagLevel; matches: RedFlag[] } {
  const text = normalise(input.text ?? "");
  const codes = new Set(input.codes ?? []);
  const onAntithyroid = ANTITHYROID.test(input.medication ?? "");
  const matches = RED_FLAGS.filter((f) => {
    if (f.level === "urgent" && !onAntithyroid) return false;
    if (f.codes.some((c) => codes.has(c))) return true;
    return f.terms.some((t) => text.includes(normalise(t)));
  });
  const level: RedFlagLevel = matches.some((m) => m.level === "emergency") ? "emergency" : matches.length ? "urgent" : "none";
  return { level, matches };
}

export const RED_FLAG_LABEL: Record<string, string> = {
  urgent: "Needs attention today",
  emergency: "Emergency symptoms",
};
