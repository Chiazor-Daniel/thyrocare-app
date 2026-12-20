/**
 * Text resources. English is the source; German is the first extra language (spec 4.1).
 * A screen asks for a key with t(lang, key), so adding a language means adding one object here.
 */
export const LANGS = { en: "English", de: "Deutsch" } as const;
export type Lang = keyof typeof LANGS;

const en = {
  stepSymptoms: "Symptoms",
  stepDetails: "Details",
  stepReview: "Review",
  progress: "Check-in progress",
  cont: "Continue",
  back: "Back",
  review: "Review",
  save: "Save check-in",
  saving: "Saving…",
  noneOfThese: "None of these",
  somethingElse: "Something else",
  speak: "Speak",
  speakHint: "Tell us in your own words. We fill it in for you to check.",
  chooseList: "Choose from a list",
  chooseListHint: "Tap the symptoms that apply.",
  language: "Language",
} as const;

export type MessageKey = keyof typeof en;

const de: Record<MessageKey, string> = {
  stepSymptoms: "Symptome",
  stepDetails: "Details",
  stepReview: "Prüfen",
  progress: "Fortschritt des Check-ins",
  cont: "Weiter",
  back: "Zurück",
  review: "Prüfen",
  save: "Check-in speichern",
  saving: "Wird gespeichert…",
  noneOfThese: "Keines davon",
  somethingElse: "Etwas anderes",
  speak: "Sprechen",
  speakHint: "Erzählen Sie es in Ihren eigenen Worten. Wir füllen es aus, Sie prüfen es.",
  chooseList: "Aus einer Liste wählen",
  chooseListHint: "Tippen Sie auf die Symptome, die zutreffen.",
  language: "Sprache",
};

const dictionaries: Record<Lang, Record<MessageKey, string>> = { en, de };

export const isLang = (v: unknown): v is Lang => v === "en" || v === "de";

export function t(lang: string | null | undefined, key: MessageKey): string {
  return dictionaries[isLang(lang) ? lang : "en"][key];
}
