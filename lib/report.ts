import PDFDocument from "pdfkit";
import { db } from "@/lib/db";
import { adherenceSummary } from "@/lib/rules";
import { getMedication, patientTimezone } from "@/lib/queries";
import type { LabReportRow, LabResultRow, SymptomEntryRow, SymptomItemRow } from "@/lib/types";

export const REPORT_DAYS = [30, 90, 365] as const;
export const REPORT_TYPES = ["symptoms", "doses", "labs"] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

const when = (iso: string, tz: string) =>
  new Date(iso).toLocaleString("en-GB", { timeZone: tz, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** The same recorded facts as the on-screen visit summary, laid out as a downloadable PDF. */
export async function buildReportPdf(patient: { id: number; display_name: string }, days: number, types: readonly ReportType[] = REPORT_TYPES): Promise<Buffer> {
  const tz = patientTimezone(patient.id);
  const to = new Date();
  const from = new Date(to.getTime() - days * 864e5);
  const fromISO = from.toISOString();
  const toISO = to.toISOString();
  const med = getMedication(patient.id);
  const profile = db.prepare("SELECT condition FROM patient_profiles WHERE user_id = ?").get(patient.id) as { condition?: string } | undefined;

  const entries = db
    .prepare("SELECT * FROM symptom_entries WHERE patient_id = ? AND captured_at >= ? AND captured_at <= ? ORDER BY captured_at")
    .all(patient.id, fromISO, toISO) as SymptomEntryRow[];
  const items = entries.length
    ? (db.prepare(`SELECT * FROM symptom_items WHERE entry_id IN (${entries.map(() => "?").join(",")})`).all(...entries.map((e) => e.id)) as SymptomItemRow[])
    : [];
  const adherence = adherenceSummary(patient.id, fromISO, toISO);
  const reports = db
    .prepare("SELECT * FROM lab_reports WHERE patient_id = ? AND sample_date >= ? AND sample_date <= ? ORDER BY sample_date")
    .all(patient.id, fromISO.slice(0, 10), toISO.slice(0, 10)) as LabReportRow[];
  const results = reports.length
    ? (db
        .prepare(`SELECT * FROM lab_results WHERE is_current = 1 AND confirmed_at IS NOT NULL AND report_id IN (${reports.map(() => "?").join(",")}) ORDER BY id`)
        .all(...reports.map((r) => r.id)) as LabResultRow[])
    : [];

  const doc = new PDFDocument({ size: "A4", margin: 48, info: { Title: "ThyroCare visit summary", Author: "ThyroCare" } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));

  const h = (text: string) => doc.moveDown(0.8).font("Helvetica-Bold").fontSize(13).fillColor("#111").text(text).moveDown(0.2);
  const p = (text: string, size = 10.5, color = "#222") => doc.font("Helvetica").fontSize(size).fillColor(color).text(text);

  doc.font("Helvetica-Bold").fontSize(20).fillColor("#111").text("Visit summary");
  p(
    `${patient.display_name} · ${profile?.condition === "hyper" ? "Hyperthyroidism" : profile?.condition === "hypo" ? "Hypothyroidism" : "Condition not recorded"} (patient-entered) · last ${days} days`,
    11,
    "#444"
  );
  p(`Generated ${when(toISO, tz)} (${tz})`, 10, "#666");
  doc.moveDown(0.4);
  p("This is a summary of information recorded by the patient. It is not a medical diagnosis. Symptoms are patient-reported and do not establish a medication side effect.", 9.5, "#7a3b00");

  h("Medication on record");
  if (med) {
    p(`${med.name} ${med.dose_value} ${med.dose_unit}`);
    p(`Source: ${med.source ?? "patient entry"}. Instructions: ${med.instructions || "not provided"}.`, 9.5, "#555");
  } else p("No medication recorded.", 10.5, "#666");

  if (types.includes("doses")) {
  h("Dose responses");
  p(
    adherence.total
      ? `${adherence.taken} taken, ${adherence.delayed} delayed, ${adherence.skipped} skipped, ${adherence.missed} reported missed, ${adherence.unanswered} with no response. Response rate counts explicit answers only; no response is not counted as missed.`
      : "No doses were scheduled in this period."
  );

  }

  if (types.includes("symptoms")) {
  h("Symptoms reported by the patient");
  if (!entries.length) p("No symptom entries in this period.", 10.5, "#666");
  for (const e of entries) {
    const its = items.filter((i) => i.entry_id === e.id);
    const line = its.length ? its.map((i) => `${i.label ?? i.symptom_code} (${i.severity ?? "severity not provided"})`).join("; ") : "None of the listed symptoms";
    doc.font("Helvetica-Bold").fontSize(10).fillColor("#222").text(`${when(e.captured_at, tz)}  ·  ${e.source ?? "check-in"}${e.red_flag_level ? "  ·  urgent-care guidance was shown" : ""}`);
    p(line);
    if (e.note) p(`“${e.note}”`, 9.5, "#555");
    doc.moveDown(0.3);
  }

  }

  if (types.includes("labs")) {
  h("Confirmed laboratory results");
  if (!results.length) p("No confirmed results in this period.", 10.5, "#666");
  for (const r of reports) {
    const rows = results.filter((x) => x.report_id === r.id);
    if (!rows.length) continue;
    doc.font("Helvetica-Bold").fontSize(10).fillColor("#222").text(`Sample ${r.sample_date}${r.laboratory_name ? ` · ${r.laboratory_name}` : ""}`);
    for (const x of rows) p(`${x.test_code}: ${x.value_text} ${x.unit ?? ""}   (lab reference ${x.ref_text ?? "not given"})`);
    doc.moveDown(0.3);
  }
  p("Reference ranges are the laboratory's own. Discuss results with the treating clinician.", 9, "#666");
  }

  doc.end();
  return done;
}
