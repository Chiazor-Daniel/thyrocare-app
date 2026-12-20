"use server";

import { db, audit } from "@/lib/db";
import { requirePatient } from "@/lib/session";
import { SYMPTOMS } from "@/lib/symptoms";
import { extractJson, groundSeverity, normaliseSuggestion, suggestByKeywords, type VoiceSuggestion } from "@/lib/voice";
import { askAi, labPrompt, summaryPrompt, aiAvailable, type LabLine } from "@/lib/ai";
import { adherenceSummary } from "@/lib/rules";
import { getMedication } from "@/lib/queries";
import { consume } from "@/lib/rate-limit";
import type { LabResultRow, SymptomItemRow } from "@/lib/types";

export type AiResult = { text?: string; error?: string };

const FAIL = "The assistant is not available right now. Your records are unaffected.";

async function gate(userId: number): Promise<string | null> {
  if (!(await aiAvailable())) return FAIL;
  const l = consume(`ai:${userId}`, 12, 10 * 60_000);
  return l.ok ? null : "Please wait a few minutes before asking again.";
}

export async function explainLabs(reportId: number): Promise<AiResult> {
  const u = await requirePatient();
  const blocked = await gate(u.id);
  if (blocked) return { error: blocked };
  const report = db.prepare("SELECT sample_date FROM lab_reports WHERE id = ? AND patient_id = ?").get(reportId, u.id) as
    | { sample_date: string }
    | undefined;
  if (!report) return { error: "Report not found." };
  const rows = db
    .prepare("SELECT * FROM lab_results WHERE report_id = ? AND is_current = 1 AND confirmed_at IS NOT NULL ORDER BY id")
    .all(reportId) as LabResultRow[];
  if (!rows.length) return { error: "Confirm the values first, then ask for an explanation." };
  const lines: LabLine[] = rows.map((r) => ({ test: r.test_code, value: r.value_text ?? "", unit: r.unit, ref: r.ref_text, date: report.sample_date }));
  audit(u.id, u.id, "ai.lab_explain", "lab_report", reportId);
  const text = await askAi(labPrompt(lines));
  return text ? { text } : { error: FAIL };
}

export async function summariseVisit(days: number): Promise<AiResult> {
  const u = await requirePatient();
  const blocked = await gate(u.id);
  if (blocked) return { error: blocked };
  const d = [30, 90, 365].includes(days) ? days : 90;
  const to = new Date();
  const from = new Date(to.getTime() - d * 864e5);
  const fromISO = from.toISOString();
  const toISO = to.toISOString();

  const items = db
    .prepare(
      `SELECT i.* FROM symptom_items i JOIN symptom_entries e ON e.id = i.entry_id
       WHERE e.patient_id = ? AND e.captured_at >= ? AND e.captured_at <= ?`
    )
    .all(u.id, fromISO, toISO) as SymptomItemRow[];
  const counts = new Map<string, { label: string; severity: string | null; count: number }>();
  for (const i of items) {
    const label = i.label ?? "Other symptom";
    const k = `${label}|${i.severity ?? ""}`;
    const c = counts.get(k) ?? { label, severity: i.severity, count: 0 };
    c.count++;
    counts.set(k, c);
  }

  const a = adherenceSummary(u.id, fromISO, toISO);
  const labs = db
    .prepare(
      `SELECT r.*, lr.sample_date FROM lab_results r JOIN lab_reports lr ON lr.id = r.report_id
       WHERE lr.patient_id = ? AND lr.sample_date >= ? AND lr.sample_date <= ? AND r.is_current = 1 AND r.confirmed_at IS NOT NULL
       ORDER BY lr.sample_date`
    )
    .all(u.id, fromISO.slice(0, 10), toISO.slice(0, 10)) as (LabResultRow & { sample_date: string })[];
  const profile = db.prepare("SELECT condition FROM patient_profiles WHERE user_id = ?").get(u.id) as { condition?: string } | undefined;
  const med = getMedication(u.id);

  audit(u.id, u.id, "ai.visit_summary", "patient", u.id, { days: d });
  const text = await askAi(
    summaryPrompt({
      condition: profile?.condition === "hyper" ? "hyperthyroidism" : profile?.condition === "hypo" ? "hypothyroidism" : null,
      days: d,
      medication: med?.name ?? null,
      symptoms: [...counts.values()],
      adherence: a.total ? { taken: a.taken, answered: a.answered, unanswered: a.unanswered } : null,
      labs: labs.map((r) => ({ test: r.test_code, value: r.value_text ?? "", unit: r.unit, ref: r.ref_text, date: r.sample_date })),
    })
  );
  return text ? { text } : { error: FAIL };
}

const VOICE_SYSTEM =
  "You turn a patient's spoken note into tick-boxes for a symptom diary. Reply with JSON only, no prose. " +
  'Shape: {"symptoms":[{"code":"<one code from the list>","severity":"Mild"|"Moderate"|"Severe"|null,"onset":"Today"|"This week"|"Over 2 weeks"|null}],"other":"<short text for a symptom not in the list>"|null}. ' +
  "Use only codes from the list. Set severity or onset only if the patient clearly said it, otherwise null. " +
  "Never diagnose, never link a symptom to a medicine, never add a symptom the patient did not mention.";

export async function suggestFromVoice(transcript: string): Promise<{ suggestion?: VoiceSuggestion; error?: string }> {
  const u = await requirePatient();
  const text = transcript.trim().slice(0, 1500);
  if (!text) return { error: "Say or type something first." };
  const profile = db.prepare("SELECT condition FROM patient_profiles WHERE user_id = ?").get(u.id) as { condition?: string } | undefined;
  const side = profile?.condition === "hyper" ? "hyper" : "hypo";
  const allowed = SYMPTOMS.filter((s) => s.side === "common" || s.side === side);
  const codes = allowed.map((s) => s.code);

  if (await aiAvailable()) {
    const limit = consume(`ai:${u.id}`, 12, 10 * 60_000);
    if (limit.ok) {
      audit(u.id, u.id, "ai.voice_suggest", "patient", u.id);
      const reply = await askAi(
        `Codes: ${allowed.map((s) => `${s.code} (${s.label})`).join(", ")}\nPatient said: "${text}"`,
        { system: VOICE_SYSTEM, raw: true }
      );
      const parsed = reply ? normaliseSuggestion(extractJson(reply), codes) : null;
      if (parsed) return { suggestion: groundSeverity(parsed, text) };
    }
  }
  return { suggestion: suggestByKeywords(text, codes) };
}
