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
  requireClinicAdmin,
  requireClinician,
  requirePatient,
  requireSystemAdmin,
  setPendingMfa,
  setUser,
} from "@/lib/session";
import type { Role } from "@/lib/session";
import { env } from "@/lib/env";
import { hashPassword, verifyPassword } from "@/lib/password";
import { verifyTotp } from "@/lib/totp";
import { encryptBytes } from "@/lib/crypto";
import { activeGrant, canReadPatient } from "@/lib/access";
import { publish } from "@/lib/events";
import { inc } from "@/lib/metrics";
import { consume } from "@/lib/rate-limit";
import { getMedication, localDateIn, patientTimezone } from "@/lib/queries";
import { assessRedFlags, RED_FLAG_LABEL } from "@/lib/red-flags";
import { doseInstantOn } from "@/lib/schedule";
import { HEART_RATE, insertReading } from "@/lib/sensor";
import {
  checkInSchema,
  clinicAdminCreateSchema,
  clinicianNoteSchema,
  demoSignInSchema,
  doseSchema,
  forgotPasswordSchema,
  grantSchema,
  labCorrectionSchema,
  medicationSchema,
  mfaCodeSchema,
  parse,
  profileSchema,
  registerSchema,
  reportSchema,
  resetPasswordSchema,
  reviewSchema,
  revokeSchema,
  setupSchema,
  signInSchema,
  staffInviteSchema,
  staffStatusSchema,
  clinicSettingsSchema,
} from "@/lib/validation";
import type { LabReportRow, LabResultRow, ShareGrantRow, UserRow } from "@/lib/types";

type AuthUser = {
  id: number;
  email: string;
  role: Role;
  display_name: string;
  password_hash: string | null;
  mfa_secret: string | null;
  is_demo: number | null;
};

/** Shared tail of both sign-in paths: MFA step when enrolled, otherwise a full session. */
async function completeSignIn(u: AuthUser): Promise<never> {
  const staff = db.prepare("SELECT account_status FROM clinician_profiles WHERE user_id = ?").get(u.id) as
    | { account_status: string | null }
    | undefined;
  if (u.role === "clinician" && staff?.account_status === "suspended") redirect("/sign-in?error=suspended");
  if (env.mfaEnforced && u.mfa_secret) {
    await setPendingMfa(u.id);
    redirect("/mfa");
  }
  await setUser(u.id);
  audit(u.id, null, "auth.signed_in", "user", u.id, { mfa: false, demo: u.is_demo === 1 });
  redirect(await homeFor(u));
}

/** Issues a one-time reset token and delivers the link through the configured webhook. */
function sendResetLink(id: number, email: string) {
  const token = crypto.randomBytes(32).toString("base64url");
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const expires = new Date(Date.now() + 60 * 60_000).toISOString();
  db.prepare("UPDATE users SET reset_token_hash = ?, reset_expires_at = ? WHERE id = ?").run(tokenHash, expires, id);
  const link = `${env.appBaseUrl.replace(/\/$/, "")}/reset-password?token=${encodeURIComponent(token)}`;
  if (env.resetWebhookUrl) {
    void fetch(env.resetWebhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, link, expires_at: expires }),
    }).catch(() => {});
  }
  if (!env.resetWebhookUrl) console.info(`[thyrocare] password reset link for ${email}: ${link}`);
  return token;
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
  // A demo-seeded account is not a credential outside demo mode, whatever hash it carries.
  if (!u || (u.is_demo && !env.demoMode) || !verifyPassword(input.password, u.password_hash)) {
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

/** Demo-only: one plausible resting heart-rate reading, so the live chart can be shown. */
export async function demoSensorReading() {
  const u = await requirePatient();
  if (!env.demoMode) redirect("/records?tab=vitals");
  if (!consume(`sensor-demo:${u.id}`, 12, 60_000).ok) {
    redirect("/records?tab=vitals&toast=" + encodeURIComponent("Slow down — try again in a minute"));
  }
  const reading = insertReading(u.id, {
    metric: HEART_RATE,
    value: 64 + Math.floor(Math.random() * 16),
    unit: "bpm",
    recordedAt: new Date().toISOString(),
    source: "demo device",
  });
  audit(u.id, u.id, "sensor.demo", "sensor_reading", reading.id, { metric: HEART_RATE });
  inc("tc_sensor_readings_total", "Sensor readings accepted by the ingest endpoint");
  publish(u.id, "sensor");
  revalidatePath("/records");
  redirect("/records?tab=vitals&toast=" + encodeURIComponent("Test reading received"));
}

export async function register(formData: FormData) {
  const input = parse(registerSchema, {
    displayName: formData.get("displayName"),
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!input) redirect("/register?error=fields");
  if (!consume(`register:${input.email}`, 5, 60 * 60_000).ok) redirect("/register?error=throttled");
  const existing = db.prepare("SELECT id FROM users WHERE lower(email) = ?").get(input.email);
  if (existing) redirect("/register?error=exists");
  const res = db
    .prepare("INSERT INTO users (email, role, display_name, password_hash) VALUES (?, 'patient', ?, ?)")
    .run(input.email, input.displayName, hashPassword(input.password));
  const id = Number(res.lastInsertRowid);
  db.prepare("INSERT INTO patient_profiles (user_id) VALUES (?)").run(id);
  audit(id, id, "auth.registered", "user", id);
  await setUser(id);
  redirect("/setup");
}

/**
 * Reset link is emailed by the operator's webhook. Locally no mail is sent, so
 * the link is shown on the page and logged; the response never reveals whether
 * the address exists.
 */
export async function requestPasswordReset(formData: FormData) {
  const input = parse(forgotPasswordSchema, { email: formData.get("email") });
  if (!input) redirect("/forgot-password?error=email");
  if (!consume(`reset:${input.email}`, 3, 15 * 60_000).ok) redirect("/forgot-password?error=throttled");
  const u = db.prepare("SELECT id, email FROM users WHERE lower(email) = ?").get(input.email) as
    | { id: number; email: string }
    | undefined;
  if (!u) redirect("/forgot-password?sent=1");
  const token = sendResetLink(u.id, u.email);
  audit(u.id, u.id, "auth.reset_requested", "user", u.id);
  redirect(`/forgot-password?sent=1${env.resetWebhookUrl ? "" : `&dev=${encodeURIComponent(token)}`}`);
}

export async function resetPassword(formData: FormData) {
  const back = "/reset-password?token=" + encodeURIComponent(String(formData.get("token") ?? ""));
  const input = parse(resetPasswordSchema, {
    token: formData.get("token"),
    password: formData.get("password"),
    confirm: formData.get("confirm"),
  });
  if (!input) redirect(back + "&error=fields");
  const tokenHash = crypto.createHash("sha256").update(input.token).digest("hex");
  const u = db.prepare("SELECT id, reset_expires_at FROM users WHERE reset_token_hash = ?").get(tokenHash) as
    | { id: number; reset_expires_at: string | null }
    | undefined;
  if (!u?.reset_expires_at || Date.parse(u.reset_expires_at) < Date.now()) redirect(back + "&error=invalid");
  db.prepare(
    "UPDATE users SET password_hash = ?, reset_token_hash = NULL, reset_expires_at = NULL, session_version = session_version + 1 WHERE id = ?"
  ).run(hashPassword(input.password), u.id);
  audit(u.id, u.id, "auth.password_reset", "user", u.id);
  redirect("/sign-in?reset=1");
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
  if (formData.get("consent") !== "on") redirect("/setup?error=consent");
  const fields = parse(setupSchema.omit({ consent: true }), {
    condition: formData.get("condition"),
    timezone: formData.get("timezone"),
    dateOfBirth: formData.get("dateOfBirth") ?? "",
    language: formData.get("language") ?? "en",
    clinic: formData.get("clinic") ?? "",
    contactPref: formData.get("contactPref") ?? "in_app",
  });
  if (!fields) redirect("/setup?error=fields");
  db.prepare(
    `UPDATE patient_profiles
     SET condition = ?, condition_source = 'patient', timezone = ?, date_of_birth = ?, language = ?,
         clinic = ?, contact_pref = ?, consent_at = ?, setup_complete = 1
     WHERE user_id = ?`
  ).run(
    fields.condition,
    fields.timezone,
    fields.dateOfBirth,
    fields.language,
    fields.clinic || null,
    fields.contactPref,
    new Date().toISOString(),
    u.id
  );
  audit(u.id, u.id, "setup.completed", "patient_profile", u.id, {
    condition: fields.condition,
    condition_source: "patient",
    language: fields.language,
  });
  redirect("/thyroid");
}

export async function updateProfile(formData: FormData) {
  const u = await requirePatient();
  const input = parse(profileSchema, {
    displayName: formData.get("displayName"),
    condition: formData.get("condition"),
    timezone: formData.get("timezone"),
    dateOfBirth: formData.get("dateOfBirth") ?? "",
    language: formData.get("language") ?? "en",
    clinic: formData.get("clinic") ?? "",
    contactPref: formData.get("contactPref") ?? "in_app",
  });
  if (!input) redirect("/settings?error=fields");
  db.prepare("UPDATE users SET display_name = ? WHERE id = ?").run(input.displayName, u.id);
  db.prepare(
    `UPDATE patient_profiles
     SET condition = ?, condition_source = 'patient', timezone = ?, date_of_birth = ?, language = ?, clinic = ?, contact_pref = ?
     WHERE user_id = ?`
  ).run(input.condition, input.timezone, input.dateOfBirth, input.language, input.clinic || null, input.contactPref, u.id);
  audit(u.id, u.id, "profile.updated", "patient_profile", u.id, {
    condition: input.condition,
    timezone: input.timezone,
    language: input.language,
  });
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

type MedicationInput = { name: string; doseValue: number; doseUnit: string; instructions: string; times: string[] };

function readMedication(formData: FormData) {
  return parse(medicationSchema, {
    name: formData.get("name"),
    doseValue: formData.get("doseValue"),
    doseUnit: formData.get("doseUnit"),
    instructions: formData.get("instructions") ?? "",
    times: formData.getAll("times").map(String).filter(Boolean),
  });
}

/**
 * Upsert the medication and move the schedule to a new version when times change.
 * Today's unanswered dose is rebuilt from the current schedule so the dashboard
 * never shows a reminder the schedule no longer contains.
 */
function applyMedication(patientId: number, actorId: number, input: MedicationInput, action: string) {
  const now = new Date().toISOString();
  const tz = patientTimezone(patientId);
  const today = localDateIn(new Date(), tz);
  const existing = getMedication(patientId);
  let medicationId = existing?.id;

  if (medicationId) {
    db.prepare("UPDATE medications SET name=?, dose_value=?, dose_unit=?, instructions=? WHERE id=?")
      .run(input.name, input.doseValue, input.doseUnit, input.instructions, medicationId);
  } else {
    const r = db.prepare(
      "INSERT INTO medications (patient_id,name,dose_value,dose_unit,instructions,source,verification_status,created_at) VALUES (?,?,?,?,?,?,?,?)"
    ).run(patientId, input.name, input.doseValue, input.doseUnit, input.instructions, "patient", "self-reported", now);
    medicationId = Number(r.lastInsertRowid);
  }

  const timesJson = JSON.stringify(input.times);
  let scheduleId: number;
  if (!existing || existing.times_json !== timesJson) {
    if (existing) {
      const [y, m, d] = today.split("-").map(Number) as [number, number, number];
      const yesterday = new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
      db.prepare("UPDATE medication_schedules SET end_date = ? WHERE id = ?").run(yesterday, existing.schedule_id);
    }
    const version = (db.prepare("SELECT MAX(version) AS v FROM medication_schedules WHERE medication_id = ?").get(medicationId) as { v: number | null }).v ?? 0;
    const r = db.prepare(
      "INSERT INTO medication_schedules (medication_id,times_json,start_date,end_date,timezone,version,created_by,created_at) VALUES (?,?,?,NULL,?,?,?,?)"
    ).run(medicationId, timesJson, today, tz, version + 1, actorId, now);
    scheduleId = Number(r.lastInsertRowid);
  } else {
    scheduleId = existing.schedule_id;
  }

  const dayStart = doseInstantOn(today, "00:00", tz);
  if (dayStart) {
    db.prepare("DELETE FROM dose_events WHERE patient_id = ? AND response_status = 'unanswered' AND scheduled_at >= ?")
      .run(patientId, dayStart.toISOString());
    const exists = db.prepare("SELECT id FROM dose_events WHERE schedule_id = ? AND scheduled_at = ?");
    const insert = db.prepare(
      "INSERT INTO dose_events (schedule_id,patient_id,scheduled_at,response_status,recorded_at) VALUES (?,?,?,'unanswered',?)"
    );
    for (const hhmm of input.times) {
      const at = doseInstantOn(today, hhmm, tz);
      if (at && !exists.get(scheduleId, at.toISOString())) insert.run(scheduleId, patientId, at.toISOString(), now);
    }
  }

  audit(actorId, patientId, action, "medication", medicationId, { times: input.times });
  inc("thyrocare_actions_total", "Server actions by outcome", { action: "medication", outcome: "saved" });
  publish(patientId, "dose");
  revalidatePath("/thyroid");
}

export async function saveMedication(formData: FormData) {
  const u = await requirePatient();
  const input = readMedication(formData);
  if (!input) redirect("/medications?error=fields");
  applyMedication(u.id, u.id, input, "medication.saved");
  revalidatePath("/medications");
  redirect("/medications?toast=" + encodeURIComponent("Medication saved"));
}

export async function amendMedication(formData: FormData) {
  const u = await requireClinician();
  const patientId = Number(formData.get("patientId"));
  if (!Number.isInteger(patientId) || !canReadPatient(u.id, patientId, "amend")) return;
  const input = readMedication(formData);
  if (!input) redirect(`/clinician/patients/${patientId}?toast=` + encodeURIComponent("Check the medication details"));
  applyMedication(patientId, u.id, input, "medication.clinician_amended");
  revalidatePath(`/clinician/patients/${patientId}`);
  redirect(`/clinician/patients/${patientId}?toast=` + encodeURIComponent("Schedule amended"));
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
    amend: formData.get("scope_amend") === "on",
  });
  if (!input) return;
  const clinicianId = input.clinician;
  const days = input.days;
  // Summary is always included; everything else, including the right to change
  // the medication schedule, is opt-in.
  const scope = [
    "summary",
    ...(input.labs ? ["labs"] : []),
    ...(input.originalFiles ? ["original_files"] : []),
    ...(input.amend ? ["amend"] : []),
  ];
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
  redirect(`/clinician/patients/${input.patientId}?toast=` + encodeURIComponent("Marked as reviewed"));
}

type ClinicRow = { id: number; name: string; timezone: string };

function clinicOf(userId: number): ClinicRow | undefined {
  return db
    .prepare("SELECT c.* FROM clinics c JOIN clinician_profiles cp ON cp.clinic_id = c.id WHERE cp.user_id = ?")
    .get(userId) as ClinicRow | undefined;
}

/** Clinic administrators add colleagues to their own clinic; they never see patient records. */
export async function inviteStaff(formData: FormData) {
  const u = await requireClinicAdmin();
  const input = parse(staffInviteSchema, {
    displayName: formData.get("displayName"),
    email: formData.get("email"),
    title: formData.get("title") ?? "",
  });
  if (!input) redirect("/clinic-admin?error=fields");
  const clinic = clinicOf(u.id);
  if (!clinic) redirect("/clinic-admin?error=noclinic");
  if (db.prepare("SELECT 1 FROM users WHERE lower(email) = ?").get(input.email)) redirect("/clinic-admin?error=exists");

  const res = db.prepare("INSERT INTO users (email, role, display_name) VALUES (?, 'clinician', ?)").run(input.email, input.displayName);
  const id = Number(res.lastInsertRowid);
  db.prepare("INSERT INTO clinician_profiles (user_id, clinic, title, clinic_id, account_status) VALUES (?,?,?,?,'invited')").run(
    id,
    clinic.name,
    input.title,
    clinic.id
  );
  const token = sendResetLink(id, input.email);
  audit(u.id, null, "staff.invited", "user", id, { clinic_id: clinic.id });
  const dev = env.resetWebhookUrl ? "" : `&dev=${encodeURIComponent(token)}`;
  redirect(`/clinic-admin?invited=${encodeURIComponent(input.email)}${dev}`);
}

export async function setStaffStatus(formData: FormData) {
  const u = await requireClinicAdmin();
  const input = parse(staffStatusSchema, { userId: formData.get("userId"), status: formData.get("status") });
  if (!input) return;
  const clinic = clinicOf(u.id);
  const target = db.prepare("SELECT clinic_id, account_status FROM clinician_profiles WHERE user_id = ?").get(input.userId) as
    | { clinic_id: number | null; account_status: string | null }
    | undefined;
  if (!clinic || !target || target.clinic_id !== clinic.id) return;
  db.prepare("UPDATE clinician_profiles SET account_status = ? WHERE user_id = ?").run(input.status, input.userId);
  if (input.status === "suspended") bumpSessionVersion(input.userId);
  audit(u.id, null, `staff.${input.status}`, "user", input.userId, { clinic_id: clinic.id });
  revalidatePath("/clinic-admin");
  redirect(`/clinic-admin?toast=` + encodeURIComponent(input.status === "suspended" ? "Account suspended" : "Account reactivated"));
}

export async function updateClinic(formData: FormData) {
  const u = await requireClinicAdmin();
  const input = parse(clinicSettingsSchema, { name: formData.get("name"), timezone: formData.get("timezone") });
  if (!input) redirect("/clinic-admin?error=fields");
  const clinic = clinicOf(u.id);
  if (!clinic) redirect("/clinic-admin?error=noclinic");
  db.prepare("UPDATE clinics SET name = ?, timezone = ? WHERE id = ?").run(input.name, input.timezone, clinic.id);
  // The clinician header reads the denormalised name; keep the two in step.
  db.prepare("UPDATE clinician_profiles SET clinic = ? WHERE clinic_id = ?").run(input.name, clinic.id);
  audit(u.id, null, "clinic.settings_updated", "clinic", clinic.id, { timezone: input.timezone });
  revalidatePath("/clinic-admin");
  redirect("/clinic-admin?toast=" + encodeURIComponent("Clinic settings saved"));
}

/** System administrators create the account that runs a clinic; the invitee sets their own password. */
export async function createClinicAdmin(formData: FormData) {
  const u = await requireSystemAdmin();
  const input = parse(clinicAdminCreateSchema, {
    displayName: formData.get("displayName"),
    email: formData.get("email"),
    clinicId: formData.get("clinicId"),
  });
  if (!input) redirect("/system-admin?error=fields");
  const clinic = db.prepare("SELECT id, name FROM clinics WHERE id = ?").get(input.clinicId) as { id: number; name: string } | undefined;
  if (!clinic) redirect("/system-admin?error=noclinic");
  if (db.prepare("SELECT 1 FROM users WHERE lower(email) = ?").get(input.email)) redirect("/system-admin?error=exists");

  const res = db.prepare("INSERT INTO users (email, role, display_name) VALUES (?, 'clinic_admin', ?)").run(input.email, input.displayName);
  const id = Number(res.lastInsertRowid);
  db.prepare("INSERT INTO clinician_profiles (user_id, clinic, title, clinic_id, account_status) VALUES (?,?,?,?,'active')").run(
    id,
    clinic.name,
    "Clinic administrator",
    clinic.id
  );
  const token = sendResetLink(id, input.email);
  audit(u.id, null, "admin.clinic_admin_created", "user", id, { clinic_id: clinic.id });
  revalidatePath("/system-admin");
  const dev = env.resetWebhookUrl ? "" : `&dev=${encodeURIComponent(token)}`;
  redirect(`/system-admin?invited=${encodeURIComponent(input.email)}${dev}`);
}
