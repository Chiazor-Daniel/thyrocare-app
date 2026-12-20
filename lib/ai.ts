import { env } from "@/lib/env";
import { fetchWithRetry } from "@/lib/resilience";

export const AI_NOTE = "AI-written from your recorded values. It is not medical advice. Discuss it with your clinician.";

const SYSTEM = [
  "You write short plain-English notes for a thyroid-care app. Use calm, neutral wording at a school reading level.",
  "Only restate the values you are given. Never diagnose, never say a person is cured, recovered, fine or healthy,",
  "never suggest a dose or any change to, or stopping of, any medicine, and never say a symptom was caused by a medicine.",
  "Say a value is below, inside or above the lab's reference range only when a range is given.",
  "End with one sentence telling the reader to discuss the results with their clinician. No markdown, no headings.",
].join(" ");

// Last line of defence: if the model slips into advice or a diagnosis, show nothing rather than that.
const FORBIDDEN =
  /\byou (should|must|need to) (take|stop|increase|decrease|skip|double|reduce)\b|\b(increas|decreas|doubl|stop|reduc|chang|skip|adjust|rais|lower)\w* ((your|the|a|an|next|extra) ){0,2}(dose|dosage|medicine|medication|levothyroxine|thiamazole|methimazole|tablets?|pills?)\b|\byou (have|are suffering from) (hypo|hyper)thyroid|\byou (are|have) (cured|recovered|fine|healthy)\b/i;

export const screenAi = (text: string) => (FORBIDDEN.test(text) ? null : text.trim() || null);

export type LabLine = { test: string; value: string; unit: string | null; ref: string | null; date: string };

const labText = (l: LabLine) => `${l.date}: ${l.test} ${l.value}${l.unit ? ` ${l.unit}` : ""}${l.ref ? ` (lab reference ${l.ref})` : " (no reference range given)"}`;

/** Test names, values, units, ranges and dates only: no name, email, birth date, clinic or notes. */
export const labPrompt = (lines: LabLine[]) =>
  `Explain in 3 to 5 short sentences what these thyroid blood tests measure and how each value compares with the lab's range.\n${lines.map(labText).join("\n")}`;

export type SummaryInput = {
  condition: string | null;
  days: number;
  medication: string | null;
  symptoms: { label: string; severity: string | null; count: number }[];
  adherence: { taken: number; answered: number; unanswered: number } | null;
  labs: LabLine[];
};

export function summaryPrompt(i: SummaryInput) {
  const sym = i.symptoms.length
    ? i.symptoms.map((s) => `${s.label}${s.severity ? ` (${s.severity})` : ""} x${s.count}`).join("; ")
    : "none recorded";
  const adh = i.adherence
    ? `${i.adherence.taken} taken of ${i.adherence.answered} answered doses; ${i.adherence.unanswered} with no answer (not counted as missed)`
    : "not recorded";
  return [
    `Write a 4 to 6 sentence neutral summary for a clinician of the last ${i.days} days of patient-reported records.`,
    `Condition (patient-entered): ${i.condition ?? "not recorded"}. Medication on record: ${i.medication ?? "none recorded"}.`,
    `Symptoms reported by the patient: ${sym}.`,
    `Dose answers: ${adh}.`,
    `Confirmed lab results: ${i.labs.length ? i.labs.map(labText).join("; ") : "none in this period"}.`,
  ].join("\n");
}

// Ollama's hosted API (OLLAMA_URL=https://ollama.com) needs a key; a local daemon does not.
const authHeaders = (): Record<string, string> => (env.ollamaKey ? { authorization: `Bearer ${env.ollamaKey}` } : {});

let probe = { at: 0, ok: false };

/** True when the local Ollama answers. Cached for 30 s so pages stay fast when it is off. */
export async function aiAvailable() {
  if (!env.aiEnabled) return false;
  if (Date.now() - probe.at < 30_000) return probe.ok;
  try {
    const r = await fetch(`${env.ollamaUrl}/api/tags`, { headers: authHeaders(), signal: AbortSignal.timeout(3000) });
    probe = { at: Date.now(), ok: r.ok };
  } catch {
    probe = { at: Date.now(), ok: false };
  }
  return probe.ok;
}

/** Returns screened text, or null when the model failed or its answer was blocked. */
export async function askAi(user: string, opts: { system?: string; raw?: boolean } = {}): Promise<string | null> {
  try {
    const r = await fetchWithRetry(
      `${env.ollamaUrl}/api/chat`,
      {
        method: "POST",
        headers: { "content-type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          model: env.aiModel,
          stream: false,
          think: false,
          options: { temperature: 0.2, num_predict: 400 },
          messages: [
            { role: "system", content: opts.system ?? SYSTEM },
            { role: "user", content: user },
          ],
        }),
      },
      { retries: 1, timeoutMs: 45_000 }
    );
    if (!r.ok) return null;
    const data = (await r.json()) as { message?: { content?: string } };
    const text = data.message?.content ?? "";
    return opts.raw ? text.trim() || null : screenAi(text);
  } catch {
    return null;
  }
}
