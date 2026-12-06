"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { db, uploadsDir, audit } from "@/lib/db";
import {
  bumpSessionVersion,
  clearPendingMfa,
  clearUser,
  getUser,
  homeFor,
  pendingMfaUser,
  requireClinician,
  requirePatient,
  setPendingMfa,
  setUser,
} from "@/lib/session";
import { env } from "@/lib/env";
import { verifyPassword } from "@/lib/password";
import { verifyTotp } from "@/lib/totp";
import { encryptBytes } from "@/lib/crypto";
import { activeGrant, canReadPatient } from "@/lib/access";
import { publish } from "@/lib/events";
import { inc } from "@/lib/metrics";
import { consume } from "@/lib/rate-limit";
import { getMedication, localDateIn, patientTimezone } from "@/lib/queries";
import { assessRedFlags, RED_FLAG_LABEL } from "@/lib/red-flags";
import {
  checkInSchema,
  clinicianNoteSchema,
  demoSignInSchema,
  doseSchema,
  grantSchema,
  labCorrectionSchema,
  mfaCodeSchema,
  parse,
  profileSchema,
  reportSchema,
  reviewSchema,
  revokeSchema,
  setupSchema,
  signInSchema,
} from "@/lib/validation";
import type { LabReportRow, LabResultRow, ShareGrantRow, UserRow } from "@/lib/types";

type AuthUser = {
  id: number;
  email: string;
  role: "patient" | "clinician";
  display_name: string;
  password_hash: string | null;
  mfa_secret: string | null;
  is_demo: number | null;
};

/** Shared tail of both sign-in paths: MFA step when enrolled, otherwise a full session. */
async function completeSignIn(u: AuthUser): Promise<never> {
  if (env.mfaEnforced && u.mfa_secret) {
    await setPendingMfa(u.id);
    redirect("/mfa");
  }
  await setUser(u.id);
  audit(u.id, null, "auth.signed_in", "user", u.id, { mfa: false, demo: u.is_demo === 1 });
  redirect(await homeFor(u));
}

export async function signIn(formData: FormData) {
  const input = parse(signInSchema, {
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!input) redirect("/sign-in?error=invalid");
  if (!consume(`signin:${input.email}`, 10, 15 * 60_000).ok) {
    inc("thyrocare_rate_limited_total", "Requests rejected by the in-process limiter", { scope: "signin" });
    audit(null, null, "auth.signin_throttled", "user", null, { email: input.email });
    redirect("/sign-in?error=throttled");
  }
  const u = db.prepare("SELECT * FROM users WHERE lower(email) = ?").get(input.email) as AuthUser | undefined;
  if (!u || !verifyPassword(input.password, u.password_hash)) {
    audit(null, u?.id ?? null, "auth.signin_failed", "user", u?.id ?? null, { email: input.email });
    redirect("/sign-in?error=invalid");
  }
  await completeSignIn(u);
}

/** One-click demo cards; only demo-seeded accounts, and only when DEMO_MODE is on. */
export async function demoSignIn(formData: FormData) {
  if (!env.demoMode) redirect("/sign-in?error=invalid");
  const input = parse(demoSignInSchema, { user: formData.get("user") });
  if (!input) redirect("/sign-in?error=invalid");
  const u = db.prepare("SELECT * FROM users WHERE id = ? AND is_demo = 1").get(input.user) as AuthUser | undefined;
  if (!u) redirect("/sign-in?error=invalid");
  await completeSignIn(u);
}

export async function verifyMfa(formData: FormData) {
  const pending = await pendingMfaUser();
  if (!pending) redirect("/sign-in?error=mfa");
  if (!consume(`mfa:${pending}`, 8, 10 * 60_000).ok) {
    inc("thyrocare_rate_limited_total", "Requests rejected by the in-process limiter", { scope: "mfa" });
    redirect("/mfa?error=throttled");
  }
  const input = parse(mfaCodeSchema, { code: formData.get("code") });
  const u = db.prepare("SELECT * FROM users WHERE id = ?").get(pending) as AuthUser | undefined;
  if (!input || !u?.mfa_secret || !verifyTotp(input.code, u.mfa_secret)) {
    audit(u?.id ?? pending, null, "auth.mfa_failed", "user", u?.id ?? pending);
    redirect("/mfa?error=code");
  }
  await clearPendingMfa();
  await setUser(u.id);
  audit(u.id, null, "auth.signed_in", "user", u.id, { mfa: true });
  redirect(await homeFor(u));
}

/** Enrolment confirmation; the secret is generated and shown by /mfa/setup. */
export async function confirmMfaSetup(formData: FormData) {
  const u = await getUser();
  if (!u) redirect("/sign-in");
  const input = parse(mfaCodeSchema, { code: formData.get("code") });
  const row = db.prepare("SELECT mfa_secret FROM users WHERE id = ?").get(u.id) as { mfa_secret: string | null } | undefined;
  if (!input || !row?.mfa_secret || !verifyTotp(input.code, row.mfa_secret)) redirect("/mfa/setup?error=code");
  db.prepare("UPDATE users SET mfa_enrolled_at = ? WHERE id = ?").run(new Date().toISOString(), u.id);
  audit(u.id, u.id, "auth.mfa_enrolled", "user", u.id);
  redirect(await homeFor(u));
}

export async function signOut() {
  const u = await getUser();
  if (u) bumpSessionVersion(u.id);
  await clearPendingMfa();
  await clearUser();
  redirect("/sign-in");
}

export async function completeSetup(formData: FormData) {
  const u = await requirePatient();
  const fields = parse(setupSchema.omit({ consent: true }), {
    condition: formData.get("condition"),
    timezone: formData.get("timezone"),
  });
  if (!fields) redirect("/setup?error=fields");
  if (formData.get("consent") !== "on") redirect("/setup?error=consent");
  db.prepare("UPDATE patient_profiles SET condition = ?, timezone = ?, consent_at = ?, setup_complete = 1 WHERE user_id = ?")
    .run(fields.condition, fields.timezone, new Date().toISOString(), u.id);
  audit(u.id, u.id, "setup.completed", "patient_profile", u.id);
  redirect("/thyroid");
}

export async function updateProfile(formData: FormData) {
  const u = await requirePatient();
  const input = parse(profileSchema, {
    displayName: formData.get("displayName"),
    condition: formData.get("condition"),
    timezone: formData.get("timezone"),
  });
  if (!input) redirect("/settings?error=fields");
  db.prepare("UPDATE users SET display_name = ? WHERE id = ?").run(input.displayName, u.id);
  db.prepare("UPDATE patient_profiles SET condition = ?, timezone = ? WHERE user_id = ?").run(input.condition, input.timezone, u.id);
  audit(u.id, u.id, "profile.updated", "patient_profile", u.id, { condition: input.condition, timezone: input.timezone });
  revalidatePath("/settings");
  revalidatePath("/thyroid");
  redirect("/settings?toast=" + encodeURIComponent("Profile saved"));
}

export async function logDose(formData: FormData) {
  const u = await requirePatient();
  const input = parse(doseSchema, { eventId: formData.get("eventId"), status: formData.get("status") });
  if (!input) return;
  const ev = db.prepare("SELECT * FROM dose_events WHERE id = ? AND patient_id = ?").get(input.eventId, u.id) as { id: number } | undefined;
  if (!ev) return;
  const now = new Date().toISOString();
  db.prepare("UPDATE dose_events SET response_status = ?, responded_at = ?, recorded_at = ? WHERE id = ?")
    .run(input.status, now, now, input.eventId);
  audit(u.id, u.id, `dose.${input.status}`, "dose_event", input.eventId);
  inc("thyrocare_actions_total", "Server actions by outcome", { action: "dose", outcome: input.status });
  publish(u.id, "dose");
  revalidatePath("/thyroid");
  revalidatePath("/records");
  revalidatePath("/journal");
}

export async function saveCheckIn(payload: unknown) {
  const u = await requirePatient();
  const input = parse(checkInSchema, payload);
  if (!input) return { error: "That check-in could not be read. Choose the symptoms again.", level: "none" as const };

  // Never trust the client's flag result; re-screen on the server.
  const med = getMedication(u.id);
  const screening = assessRedFlags({
    codes: input.items.map((i) => i.code),
    text: [input.note, input.context, ...input.items.map((i) => i.label)].filter(Boolean).join(" "),
    medication: med?.name,
  });
  if (screening.level === "emergency" && !input.acknowledged)
    return { error: "Confirm you have read the emergency advice before saving.", level: screening.level };

  const now = new Date();
  const entry = db
    .prepare(
      `INSERT INTO symptom_entries (patient_id,captured_at,local_date,source,note,status,red_flag_level,context_text)
       VALUES (?,?,?,?,?,'saved',?,?)`
    )
    .run(
      u.id,
      now.toISOString(),
      localDateIn(now, patientTimezone(u.id)),
      "check-in",
      input.note,
      screening.level === "none" ? null : screening.level,
      input.context || null
    );
  const entryId = Number(entry.lastInsertRowid);
  const ins = db.prepare(
    "INSERT INTO symptom_items (entry_id,symptom_code,label,severity,onset_text,duration_text,trend,med_relationship) VALUES (?,?,?,?,?,?,?,?)"
  );
  for (const i of input.items)
    ins.run(entryId, i.code, i.label, i.severity, i.onset ?? null, i.duration ?? null, i.trend ?? null, input.medRelationship ?? null);
  audit(u.id, u.id, "checkin.saved", "symptom_entry", entryId, { red_flag_level: screening.level });
  inc("thyrocare_actions_total", "Server actions by outcome", { action: "checkin", outcome: screening.level });
  publish(u.id, "checkin");
  revalidatePath("/journal");
  revalidatePath("/thyroid");
  const toast = screening.level === "none" ? "Check-in saved to your journal" : `${RED_FLAG_LABEL[screening.level]} — saved to your journal`;
  redirect("/thyroid?toast=" + encodeURIComponent(toast));
}

const STUB_RESULTS = [
  { code: "TSH", text: "3.2", value: 3.2, unit: "mIU/L", low: 0.4, high: 4.0, ref: "0.4–4.0" },
  { code: "FT4", text: "14.2", value: 14.2, unit: "pmol/L", low: 9, high: 19, ref: "9–19" },
  { code: "T3", text: "1.1", value: 1.1, unit: "nmol/L", low: 0.9, high: 2.5, ref: "0.9–2.5" },
];

export async function uploadLab(formData: FormData) {
  const u = await requirePatient();
  if (!consume(`upload:${u.id}`, 30, 60 * 60_000).ok) {
    inc("thyrocare_rate_limited_total", "Requests rejected by the in-process limiter", { scope: "upload" });
    redirect("/records?tab=labs&toast=" + encodeURIComponent("Too many uploads. Try again in a little while."));
  }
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
  const { bytes: stored, ivHex } = encryptBytes(bytes);
  fs.writeFileSync(dest, stored);
  const sha = crypto.createHash("sha256").update(bytes).digest("hex");
  db.prepare(
    "INSERT INTO lab_files (report_id,version,filename,mime,storage_path,sha256,uploaded_at,is_original,encrypted,iv) VALUES (?,?,?,?,?,?,?,?,1,?)"
  ).run(reportId, fileVersion, filename, mime, dest, sha, now, fileVersion === 1 ? 1 : 0, ivHex);

  db.prepare("UPDATE lab_results SET is_current = 0 WHERE report_id = ?").run(reportId);
  const ins = db.prepare(
    "INSERT INTO lab_results (report_id,version,test_code,value_text,value_num,unit,ref_low,ref_high,ref_text,confirmed_at,is_current) VALUES (?,?,?,?,?,?,?,?,?,NULL,1)"
  );
  for (const r of STUB_RESULTS) ins.run(reportId, resultVersion, r.code, r.text, r.value, r.unit, r.low, r.high, r.ref);
  db.prepare("UPDATE lab_reports SET current_result_version = ?, extraction_status = 'extracted' WHERE id = ?").run(resultVersion, reportId);
  audit(u.id, u.id, "lab.uploaded", "lab_report", reportId, { result_version: resultVersion, file_version: fileVersion });
  inc("thyrocare_actions_total", "Server actions by outcome", { action: "lab_upload", outcome: "ok" });
  publish(u.id, "lab");
  revalidatePath("/records");
  redirect(`/records/labs/${reportId}?toast=` + encodeURIComponent("Demo extractor: check each value, then confirm"));
}

export async function confirmLab(formData: FormData) {
  const u = await requirePatient();
  const input = parse(reportSchema, { reportId: formData.get("reportId") });
  if (!input) return;
  const reportId = input.reportId;
  const report = db.prepare("SELECT * FROM lab_reports WHERE id = ? AND patient_id = ?").get(reportId, u.id) as LabReportRow | undefined;
  if (!report) return;
  const now = new Date().toISOString();
  db.prepare("UPDATE lab_results SET confirmed_at = ? WHERE report_id = ? AND is_current = 1").run(now, reportId);
  db.prepare("UPDATE lab_reports SET extraction_status = 'confirmed' WHERE id = ?").run(reportId);
  audit(u.id, u.id, "lab.confirmed", "lab_report", reportId, { version: report.current_result_version });
  publish(u.id, "lab");
  revalidatePath("/records");
  revalidatePath("/thyroid");
  redirect(`/records/labs/${reportId}?toast=` + encodeURIComponent("Values confirmed"));
}

export async function correctLab(formData: FormData) {
  const u = await requirePatient();
  const input = parse(labCorrectionSchema, {
    reportId: formData.get("reportId"),
    code: formData.get("code"),
    value: formData.get("value"),
  });
  if (!input) return;
  const { reportId, code, value: valueText } = input;
  const report = db.prepare("SELECT * FROM lab_reports WHERE id = ? AND patient_id = ?").get(reportId, u.id) as LabReportRow | undefined;
  if (!report) return;
  const valueNum = Number(valueText);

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
  const input = parse(grantSchema, {
    clinician: formData.get("clinician"),
    days: formData.get("days"),
    labs: formData.get("scope_labs") === "on",
    originalFiles: formData.get("scope_original_files") === "on",
  });
  if (!input) return;
  const clinicianId = input.clinician;
  const days = input.days;
  // Summary is always included; labs and original files are opt-in.
  const scope = ["summary", ...(input.labs ? ["labs"] : []), ...(input.originalFiles ? ["original_files"] : [])];
  const clinician = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'clinician'").get(clinicianId) as UserRow | undefined;
  if (!clinician) return;
  const now = new Date();
  const exp = new Date(now.getTime() + days * 864e5);
  // One live grant per patient/clinician: replace, never stack duplicates.
  db.prepare("UPDATE share_grants SET revoked_at = ? WHERE patient_id = ? AND clinician_id = ? AND revoked_at IS NULL").run(now.toISOString(), u.id, clinicianId);
  const r = db.prepare("INSERT INTO share_grants (patient_id,clinician_id,scope_json,created_at,expires_at,revoked_at) VALUES (?,?,?,?,?,NULL)")
    .run(u.id, clinicianId, JSON.stringify({ scope }), now.toISOString(), exp.toISOString());
  audit(u.id, u.id, "share.granted", "share_grant", Number(r.lastInsertRowid), { clinician_id: clinicianId, days });
  inc("thyrocare_actions_total", "Server actions by outcome", { action: "share_grant", outcome: "ok" });
  publish(u.id, "access");
  revalidatePath("/prepare/share");
  revalidatePath("/clinician");
  redirect("/prepare/share?toast=" + encodeURIComponent("Access granted to " + clinician.display_name));
}

export async function revokeGrant(formData: FormData) {
  const u = await requirePatient();
  const input = parse(revokeSchema, { grantId: formData.get("grantId") });
  if (!input) return;
  const grantId = input.grantId;
  const g = db.prepare("SELECT * FROM share_grants WHERE id = ? AND patient_id = ?").get(grantId, u.id) as ShareGrantRow | undefined;
  if (!g || g.revoked_at) return;
  db.prepare("UPDATE share_grants SET revoked_at = ? WHERE id = ?").run(new Date().toISOString(), grantId);
  audit(u.id, u.id, "share.revoked", "share_grant", grantId, { clinician_id: g.clinician_id });
  publish(g.patient_id, "access", [g.clinician_id]);
  revalidatePath("/prepare/share");
  revalidatePath("/clinician");
  revalidatePath("/clinician/patients/" + g.patient_id);
  redirect("/prepare/share?toast=" + encodeURIComponent("Access revoked"));
}

export async function saveClinicianNote(formData: FormData) {
  const u = await requireClinician();
  const input = parse(clinicianNoteSchema, { patientId: formData.get("patientId"), note: formData.get("note") });
  if (!input) return;
  const { patientId, note } = input;
  const g = activeGrant(u.id, patientId);
  if (!g) return;
  if (!canReadPatient(u.id, patientId, "summary")) return;
  const r = db.prepare("INSERT INTO clinician_notes (patient_id,clinician_id,grant_id,note,review_state,created_at) VALUES (?,?,?,?,'noted',?)")
    .run(patientId, u.id, g.id, note, new Date().toISOString());
  audit(u.id, patientId, "clinician.note", "clinician_note", Number(r.lastInsertRowid));
  revalidatePath(`/clinician/patients/${patientId}`);
  redirect(`/clinician/patients/${patientId}?toast=` + encodeURIComponent("Note saved to your own review record"));
}

/** A clinician's own acknowledgement of a review; it is never shown to the patient. */
export async function markReviewed(formData: FormData) {
  const u = await requireClinician();
  const input = parse(reviewSchema, { patientId: formData.get("patientId") });
  if (!input) return;
  if (!canReadPatient(u.id, input.patientId, "summary")) return;
  audit(u.id, input.patientId, "clinician.reviewed", "patient_record", input.patientId);
  revalidatePath(`/clinician/patients/${input.patientId}`);
}
