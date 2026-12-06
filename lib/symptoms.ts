export type Symptom = { code: string; label: string; side: "common" | "hypo" | "hyper" };

export const SYMPTOMS: Symptom[] = [
  { code: "fatigue", label: "Fatigue", side: "common" },
  { code: "low_mood", label: "Low mood", side: "common" },
  { code: "cold_intolerance", label: "Feeling cold", side: "hypo" },
  { code: "weight_gain", label: "Weight gain", side: "hypo" },
  { code: "constipation", label: "Constipation", side: "hypo" },
  { code: "dry_skin", label: "Dry skin", side: "hypo" },
  { code: "hair_loss", label: "Hair loss", side: "hypo" },
  { code: "slow_thinking", label: "Slower thinking", side: "hypo" },
  { code: "muscle_aches", label: "Muscle aches", side: "hypo" },
  { code: "palpitations", label: "Racing heartbeat", side: "hyper" },
  { code: "heat_intolerance", label: "Feeling hot", side: "hyper" },
  { code: "weight_loss", label: "Weight loss", side: "hyper" },
  { code: "tremor", label: "Shaky hands", side: "hyper" },
  { code: "anxiety", label: "Anxiety", side: "hyper" },
  { code: "insomnia", label: "Trouble sleeping", side: "hyper" },
  { code: "frequent_bowel", label: "Frequent bowel movements", side: "hyper" },
  { code: "sweating", label: "Sweating", side: "hyper" },
  { code: "irritability", label: "Irritability", side: "hyper" },
  // Red-flag symptoms. Urgent ones are screened against antithyroid medicine in lib/red-flags.ts.
  { code: "fever", label: "Fever", side: "hyper" },
  { code: "sore_throat", label: "Sore throat", side: "hyper" },
  { code: "mouth_ulcers", label: "Mouth ulcers", side: "hyper" },
  { code: "jaundice", label: "Yellow eyes or skin", side: "hyper" },
  { code: "dark_urine", label: "Dark urine", side: "hyper" },
  { code: "chest_pain", label: "Chest pain", side: "common" },
  { code: "fainting", label: "Fainting", side: "common" },
  { code: "breathlessness", label: "Severe breathlessness", side: "common" },
];

export const symptomLabel = (code: string) => SYMPTOMS.find((s) => s.code === code)?.label ?? code;

export const SEVERITIES = ["Mild", "Moderate", "Severe"] as const;
