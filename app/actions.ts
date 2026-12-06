"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { db, uploadsDir, audit } from "@/lib/db";
import { clearUser, requireClinician, requirePatient, setUser } from "@/lib/session";
import { activeGrant, canReadPatient } from "@/lib/access";
import { localDateIn, patientTimezone } from "@/lib/queries";
import type { LabReportRow, LabResultRow, ShareGrantRow, UserRow } from "@/lib/types";

const num = (v: FormDataEntryValue | null, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

export async function signIn(formData: FormData) {
  const id = num(formData.get("user"));
  const u = db.prepare("SELECT * FROM users WHERE id = ?").get(id) as { id: number; role: string } | undefined;
  if (!u) redirect("/sign-in?error=unknown");
  await setUser(u.id);
  redirect(u.role === "clinician" ? "/clinician" : "/thyroid");
}

export async function signOut() {
  await clearUser();
  redirect("/sign-in");
}

export async function completeSetup(formData: FormData) {
  const u = await requirePatient();
  const condition = String(formData.get("condition") ?? "");
  const timezone = String(formData.get("timezone") ?? "");
  const consent = formData.get("consent") === "on";
  if (!["hypo", "hyper"].includes(condition) || !["Africa/Lagos", "Europe/London", "America/New_York"].includes(timezone))
    redirect("/setup?error=fields");
  if (!consent) redirect("/setup?error=consent");
  db.prepare("UPDATE patient_profiles SET condition = ?, timezone = ?, consent_at = ?, setup_complete = 1 WHERE user_id = ?")
    .run(condition, timezone, new Date().toISOString(), u.id);
  audit(u.id, u.id, "setup.completed", "patient_profile", u.id);
  redirect("/thyroid");
}

export async function logDose(formData: FormData) {
  const u = await requirePatient();
  const eventId = num(formData.get("eventId"));
  const status = String(formData.get("status") ?? "");
  if (!["taken", "missed", "delayed", "skipped"].includes(status)) return;
  const ev = db.prepare("SELECT * FROM dose_events WHERE id = ? AND patient_id = ?").get(eventId, u.id) as { id: number } | undefined;
  if (!ev) return;
  const now = new Date().toISOString();
  db.prepare("UPDATE dose_events SET response_status = ?, responded_at = ?, recorded_at = ? WHERE id = ?")
    .run(status, now, now, eventId);
  audit(u.id, u.id, `dose.${status}`, "dose_event", eventId);
  revalidatePath("/thyroid");
  revalidatePath("/records");
  revalidatePath("/journal");
}

type ItemIn = { code: string; label: string; severity: string };

export async function saveCheckIn(items: ItemIn[], note: string) {
  const u = await requirePatient();
  const clean = (items ?? []).filter((i) => i && i.code && i.label && i.severity).slice(0, 12);
  if (!clean.length) return { error: "Choose at least one symptom." };
  const now = new Date();
  const entry = db
    .prepare("INSERT INTO symptom_entries (patient_id,captured_at,local_date,source,note,status) VALUES (?,?,?,?,?,'saved')")
    .run(u.id, now.toISOString(), localDateIn(now, patientTimezone(u.id)), "check-in", note.trim().slice(0, 1000));
  const entryId = Number(entry.lastInsertRowid);
  const ins = db.prepare(
    "INSERT INTO symptom_items (entry_id,symptom_code,label,severity,onset_text,duration_text,trend,med_relationship) VALUES (?,?,?,?,NULL,NULL,NULL,NULL)"
  );
  for (const i of clean) ins.run(entryId, i.code, i.label, i.severity);
  audit(u.id, u.id, "checkin.saved", "symptom_entry", entryId);
  revalidatePath("/journal");
  redirect("/thyroid?toast=" + encodeURIComponent("Check-in saved to your journal"));
}

const STUB_RESULTS = [
  { code: "TSH", text: "3.2", value: 3.2, unit: "mIU/L", low: 0.4, high: 4.0, ref: "0.4–4.0" },
  { code: "FT4", text: "14.2", value: 14.2, unit: "pmol/L", low: 9, high: 19, ref: "9–19" },
  { code: "T3", text: "1.1", value: 1.1, unit: "nmol/L", low: 0.9, high: 2.5, ref: "0.9–2.5" },
];

export async function uploadLab(formData: FormData) {
  const u = await requirePatient();
  const useSample = formData.get("useSample") === "1";
  const file = formData.get("file");
  const now = new Date().toISOString();

  let bytes: Buffer;
  let filename: string;
  let mime = "image/png";
  if (useSample) {
    bytes = fs.readFileSync(path.join(process.cwd(), "fixtures/labs/thyroid-panel-28-nov.png"));
    filename = "thyroid-panel-28-nov.png";
  } else {
    if (!file || typeof file === "string" || file.size === 0) redirect("/records?tab=labs&toast=" + encodeURIComponent("Choose a file first"));
    bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.length > 10 * 1024 * 1024) redirect("/records?tab=labs&toast=" + encodeURIComponent("File is larger than 10 MB"));
    mime = file.type === "application/pdf" ? "application/pdf" : file.type === "image/jpeg" ? "image/jpeg" : "image/png";
    filename = file.name.replace(/[^\w.-]/g, "_");
  }

  // The demo extractor always reads the same synthetic panel. A re-upload for
  // the same sample appends a file version and a result version to that report
  // instead of creating a duplicate report with the same date.
  const SAMPLE_LAB = "Lagos Diagnostics";
  const SAMPLE_DATE = "2026-11-28";
  const existing = db
    .prepare("SELECT * FROM lab_reports WHERE patient_id = ? AND sample_date = ? AND laboratory_name = ? ORDER BY id DESC LIMIT 1")
    .get(u.id, SAMPLE_DATE, SAMPLE_LAB) as { id: number; current_result_version: number } | undefined;

  const reportId = existing
    ? existing.id
    : Number(
        db
          .prepare(
            "INSERT INTO lab_reports (patient_id,laboratory_name,sample_date,uploaded_at,extraction_status,current_result_version) VALUES (?,?,?,?,'extracted',1)"
          )
          .run(u.id, SAMPLE_LAB, SAMPLE_DATE, now).lastInsertRowid
      );
  const resultVersion = existing ? (existing.current_result_version ?? 1) + 1 : 1;
  const maxFile = db.prepare("SELECT max(version) AS v FROM lab_files WHERE report_id = ?").get(reportId) as { v: number | null };
  const fileVersion = (maxFile.v ?? 0) + 1;

  const dest = path.join(uploadsDir, `${reportId}-v${fileVersion}-${filename}`);
  fs.writeFileSync(dest, bytes);
  const sha = crypto.createHash("sha256").update(bytes).digest("hex");
  db.prepare("INSERT INTO lab_files (report_id,version,filename,mime,storage_path,sha256,uploaded_at,is_original) VALUES (?,?,?,?,?,?,?,?)")
    .run(reportId, fileVersion, filename, mime, dest, sha, now, fileVersion === 1 ? 1 : 0);

  db.prepare("UPDATE lab_results SET is_current = 0 WHERE report_id = ?").run(reportId);
  const ins = db.prepare(
    "INSERT INTO lab_results (report_id,version,test_code,value_text,value_num,unit,ref_low,ref_high,ref_text,confirmed_at,is_current) VALUES (?,?,?,?,?,?,?,?,?,NULL,1)"
  );
  for (const r of STUB_RESULTS) ins.run(reportId, resultVersion, r.code, r.text, r.value, r.unit, r.low, r.high, r.ref);
  db.prepare("UPDATE lab_reports SET current_result_version = ?, extraction_status = 'extracted' WHERE id = ?").run(resultVersion, reportId);
  audit(u.id, u.id, "lab.uploaded", "lab_report", reportId, { result_version: resultVersion, file_version: fileVersion });
  revalidatePath("/records");
  redirect(`/records/labs/${reportId}?toast=` + encodeURIComponent("Demo extractor: check each value, then confirm"));
}

export async function confirmLab(formData: FormData) {
  const u = await requirePatient();
  const reportId = num(formData.get("reportId"));
  const report = db.prepare("SELECT * FROM lab_reports WHERE id = ? AND patient_id = ?").get(reportId, u.id) as LabReportRow | undefined;
  if (!report) return;
  const now = new Date().toISOString();
  db.prepare("UPDATE lab_results SET confirmed_at = ? WHERE report_id = ? AND is_current = 1").run(now, reportId);
  db.prepare("UPDATE lab_reports SET extraction_status = 'confirmed' WHERE id = ?").run(reportId);
  audit(u.id, u.id, "lab.confirmed", "lab_report", reportId, { version: report.current_result_version });
  revalidatePath("/records");
  revalidatePath("/thyroid");
  redirect(`/records/labs/${reportId}?toast=` + encodeURIComponent("Values confirmed"));
}

export async function correctLab(formData: FormData) {
  const u = await requirePatient();
  const reportId = num(formData.get("reportId"));
  const code = String(formData.get("code") ?? "");
  const valueText = String(formData.get("value") ?? "").trim();
  const report = db.prepare("SELECT * FROM lab_reports WHERE id = ? AND patient_id = ?").get(reportId, u.id) as LabReportRow | undefined;
  if (!report || !code || !valueText) return;
  const valueNum = Number(valueText);
  if (!Number.isFinite(valueNum)) redirect(`/records/labs/${reportId}?toast=` + encodeURIComponent("Enter a number"));

  const current = db.prepare("SELECT * FROM lab_results WHERE report_id = ? AND is_current = 1 ORDER BY id").all(reportId) as LabResultRow[];
  const nextVersion = (report.current_result_version ?? 1) + 1;
  const now = new Date().toISOString();
  const ins = db.prepare(
    "INSERT INTO lab_results (report_id,version,test_code,value_text,value_num,unit,ref_low,ref_high,ref_text,confirmed_at,is_current) VALUES (?,?,?,?,?,?,?,?,?,?,1)"
  );
  db.prepare("UPDATE lab_results SET is_current = 0 WHERE report_id = ?").run(reportId);
  for (const r of current) {
    const isTarget = r.test_code === code;
    ins.run(reportId, nextVersion, r.test_code, isTarget ? valueText : r.value_text, isTarget ? valueNum : r.value_num, r.unit, r.ref_low, r.ref_high, r.ref_text, now);
  }
  db.prepare("UPDATE lab_reports SET current_result_version = ? WHERE id = ?").run(nextVersion, reportId);
  // Rule 4: no lab values in audit metadata. Version + test code only.
  audit(u.id, u.id, "lab.corrected", "lab_report", reportId, { version: nextVersion, test: code });
  revalidatePath("/records");
  revalidatePath("/thyroid");
  redirect(`/records/labs/${reportId}?toast=` + encodeURIComponent(`Corrected to version ${nextVersion}`));
}

export async function grantShare(formData: FormData) {
  const u = await requirePatient();
  const clinicianId = num(formData.get("clinician"));
  const days = Math.min(90, Math.max(1, num(formData.get("days"), 7)));
  // Summary is always included; labs and original files are opt-in.
  const scope = ["summary", ...["labs", "original_files"].filter((s) => formData.get(`scope_${s}`) === "on")];
  const clinician = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'clinician'").get(clinicianId) as UserRow | undefined;
  if (!clinician) return;
  const now = new Date();
  const exp = new Date(now.getTime() + days * 864e5);
  // One live grant per patient/clinician: replace, never stack duplicates.
  db.prepare("UPDATE share_grants SET revoked_at = ? WHERE patient_id = ? AND clinician_id = ? AND revoked_at IS NULL").run(now.toISOString(), u.id, clinicianId);
  const r = db.prepare("INSERT INTO share_grants (patient_id,clinician_id,scope_json,created_at,expires_at,revoked_at) VALUES (?,?,?,?,?,NULL)")
    .run(u.id, clinicianId, JSON.stringify({ scope }), now.toISOString(), exp.toISOString());
  audit(u.id, u.id, "share.granted", "share_grant", Number(r.lastInsertRowid), { clinician_id: clinicianId, days });
  revalidatePath("/prepare/share");
  revalidatePath("/clinician");
  redirect("/prepare/share?toast=" + encodeURIComponent("Access granted to " + clinician.display_name));
}

export async function revokeGrant(formData: FormData) {
  const u = await requirePatient();
  const grantId = num(formData.get("grantId"));
  const g = db.prepare("SELECT * FROM share_grants WHERE id = ? AND patient_id = ?").get(grantId, u.id) as ShareGrantRow | undefined;
  if (!g || g.revoked_at) return;
  db.prepare("UPDATE share_grants SET revoked_at = ? WHERE id = ?").run(new Date().toISOString(), grantId);
  audit(u.id, u.id, "share.revoked", "share_grant", grantId, { clinician_id: g.clinician_id });
  revalidatePath("/prepare/share");
  revalidatePath("/clinician");
  revalidatePath("/clinician/patients/" + g.patient_id);
  redirect("/prepare/share?toast=" + encodeURIComponent("Access revoked"));
}

export async function saveClinicianNote(formData: FormData) {
  const u = await requireClinician();
  const patientId = num(formData.get("patientId"));
  const note = String(formData.get("note") ?? "").trim().slice(0, 2000);
  const g = activeGrant(u.id, patientId);
  if (!g || !note) return;
  if (!canReadPatient(u.id, patientId, "summary")) return;
  const r = db.prepare("INSERT INTO clinician_notes (patient_id,clinician_id,grant_id,note,review_state,created_at) VALUES (?,?,?,?,'noted',?)")
    .run(patientId, u.id, g.id, note, new Date().toISOString());
  audit(u.id, patientId, "clinician.note", "clinician_note", Number(r.lastInsertRowid));
  revalidatePath(`/clinician/patients/${patientId}`);
  redirect(`/clinician/patients/${patientId}?toast=` + encodeURIComponent("Note saved to your own review record"));
}
