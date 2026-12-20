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
  needsMfaEnrolment,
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
import { verifyTotpStep } from "@/lib/totp";
import { sniffLabFile } from "@/lib/upload-sniff";
import { encryptBytes } from "@/lib/crypto";
import { activeGrant, canReadPatient, isGrantableClinician } from "@/lib/access";
import type { Scope } from "@/lib/access";
import { publish } from "@/lib/events";
import { inc } from "@/lib/metrics";
import { consume } from "@/lib/rate-limit";
import { getMedication, localDateIn, patientTimezone } from "@/lib/queries";
import { assessRedFlags, RED_FLAG_LABEL } from "@/lib/red-flags";
import { doseInstantOn } from "@/lib/schedule";
import { HEART_RATE, insertReading } from "@/lib/sensor";
import {
  cancelInvite,
  claimInvite,
  completeAppointment,
  markMessagesReadByClinician,
  replyToClinician,
  setGrantRole,
  createAppointment,
  createInvite,
  grantAccess,
  markMessagesRead,
  sendMessage,
  type GrantAccessResult,
} from "@/lib/care";
import { deliverPending, hasEmailProvider, markNotificationsRead, notifyNow, sendEmail } from "@/lib/notify";
import { fetchWithRetry } from "@/lib/resilience";
import { verifyRegistration } from "@/lib/verification";
import {
  checkInSchema,
  clinicAdminCreateSchema,
  clinicianNoteSchema,
  demoSignInSchema,
  doseSchema,
  forgotPasswordSchema,
  appointmentCompleteSchema,
  appointmentSchema,
  grantSchema,
  inviteClaimSchema,
  inviteIdSchema,
  inviteSchema,
  labCorrectionSchema,
  medicationSchema,
  clinicianReadSchema,
  grantRoleSchema,
  messageSchema,
  mfaCodeSchema,
  patientReplySchema,
  parse,
  profileSchema,
  registerSchema,
  reportSchema,
  resetPasswordSchema,
  renewSchema,
  reviewSchema,
  revokeSchema,
  verifyClinicianSchema,
  setupSchema,
  signInSchema,
  staffInviteSchema,
  staffStatusSchema,
  clinicSettingsSchema,
  accessRequestSchema,
} from "@/lib/validation";
import type { LabReportRow, LabResultRow, ShareGrantRow, UserRow } from "@/lib/types";

type AuthUser = {
  id: number;
  email: string;
  role: Role;
  display_name: string;
  password_hash: string | null;
  mfa_secret: string | null;
  mfa_enrolled_at: string | null;
  mfa_last_step: number | null;
  is_demo: number | null;
};

const CLINICIAN_RECORD_TABS = new Set(["overview", "checkins", "labs", "medication", "messages", "visits", "notes"]);

function clinicianRecordHref(
  patientId: number,
  opts: { tab?: string | null; toast?: string; error?: string } = {}
): string {
  const params = new URLSearchParams();
  const tab = opts.tab && CLINICIAN_RECORD_TABS.has(opts.tab) ? opts.tab : "overview";
  if (tab !== "overview") params.set("tab", tab);
  if (opts.toast) params.set("toast", opts.toast);
  if (opts.error) params.set("error", opts.error);
  const query = params.toString();
  return `/clinician/patients/${patientId}${query ? `?${query}` : ""}`;
}

/** Shared tail of both sign-in paths: MFA step when enrolled, otherwise a full session. */
async function completeSignIn(u: AuthUser): Promise<never> {
  const staff = db.prepare("SELECT account_status FROM clinician_profiles WHERE user_id = ?").get(u.id) as
    | { account_status: string | null }
    | undefined;
  if (u.role === "clinician" && staff?.account_status === "suspended") redirect("/sign-in?error=suspended");
  // A code is asked for only once the authenticator is confirmed. A secret that was generated but
  // never confirmed must not lock the person out; they are sent back to finish setup instead.
  if (env.mfaEnforced && u.mfa_secret && (u.mfa_enrolled_at || (u.is_demo && u.mfa_secret === env.demoMfaSecret))) {
    await setPendingMfa(u.id);
    redirect("/mfa");
  }
  await setUser(u.id);
  audit(u.id, null, "auth.signed_in", "user", u.id, { mfa: false, demo: u.is_demo === 1 });
  redirect(await homeFor(u));
}

/**
 * Issues a one-time reset token and delivers the link through the reset
 * webhook, or Resend when configured. Neither configured: log and return the
 * token so the local dev flow can show it.
 */
async function sendResetLink(id: number, email: string, hours = 1) {
  const token = crypto.randomBytes(32).toString("base64url");
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const expires = new Date(Date.now() + hours * 60 * 60_000).toISOString();
  db.prepare("UPDATE users SET reset_token_hash = ?, reset_expires_at = ? WHERE id = ?").run(tokenHash, expires, id);
  const link = `${env.appBaseUrl.replace(/\/$/, "")}/reset-password?token=${encodeURIComponent(token)}`;
  if (env.resetWebhookUrl) {
    await fetchWithRetry(
      env.resetWebhookUrl,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, link, expires_at: expires }),
      },
      { retries: 1, timeoutMs: 3000 }
    ).catch(() => {});
  } else if (hasEmailProvider()) {
    await sendEmail({
      to: email,
      subject: "Reset your ThyroCare password",
      text: `Use this one-time link before it expires:\n\n${link}\n\nIf you did not ask for this, ignore the message.`,
    });
  } else {
    console.info(`[thyrocare] password reset link for ${email}: ${link}`);
  }
  return token;
}

let dummyHash: string | undefined;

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
  // Do the same hashing work for an unknown address so response time does not reveal which accounts exist.
  const passwordOk = verifyPassword(input.password, u?.password_hash ?? (dummyHash ??= hashPassword(crypto.randomUUID())));
  // A demo-seeded account is not a credential outside demo mode, whatever hash it carries.
  if (!u || (u.is_demo && !env.demoMode) || !u.password_hash || !passwordOk) {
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
  const u = db.prepare("SELECT id, email, is_demo FROM users WHERE lower(email) = ?").get(input.email) as
    | { id: number; email: string; is_demo: number }
    | undefined;
  if (!u) redirect("/forgot-password?sent=1");
  const token = await sendResetLink(u.id, u.email);
  audit(u.id, u.id, "auth.reset_requested", "user", u.id);
  // The link goes on screen only for demo accounts in demo mode. Showing it for a real
  // account would let anyone take it over by typing its email address.
  const showLink = env.demoMode && u.is_demo === 1 && !env.resetWebhookUrl && !hasEmailProvider();
  redirect(`/forgot-password?sent=1${showLink ? `&dev=${encodeURIComponent(token)}` : ""}`);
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
  const step = input && u?.mfa_secret ? verifyTotpStep(input.code, u.mfa_secret) : null;
  // The same code cannot be used twice: the step is stored, and only a newer one is accepted.
  const fresh =
    step !== null &&
    db.prepare("UPDATE users SET mfa_last_step = ? WHERE id = ? AND COALESCE(mfa_last_step, -1) < ?").run(step, pending, step).changes === 1;
  if (!u || !fresh) {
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
  const step = input && row?.mfa_secret ? verifyTotpStep(input.code, row.mfa_secret) : null;
  if (step === null) redirect("/mfa/setup?error=code");
  db.prepare("UPDATE users SET mfa_enrolled_at = ?, mfa_last_step = ? WHERE id = ?").run(new Date().toISOString(), step, u.id);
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
  redirect("/start");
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

/** Snooze or dismiss today's reminder. The dose stays "no response"; it is never recorded as missed. */
export async function snoozeDose(formData: FormData) {
  const u = await requirePatient();
  const eventId = Number(formData.get("eventId"));
  const mode = String(formData.get("mode"));
  if (!Number.isInteger(eventId) || !["snooze", "dismiss", "clear"].includes(mode)) return;
  const ev = db.prepare("SELECT id, scheduled_at, response_status FROM dose_events WHERE id = ? AND patient_id = ?").get(eventId, u.id) as
    | { id: number; scheduled_at: string; response_status: string }
    | undefined;
  if (!ev || ev.response_status !== "unanswered") return;
  const until =
    mode === "snooze"
      ? new Date(Date.now() + 30 * 60_000).toISOString()
      : mode === "dismiss"
        ? new Date(new Date(ev.scheduled_at).getTime() + 24 * 3_600_000).toISOString()
        : null;
  db.prepare("UPDATE dose_events SET snoozed_until = ? WHERE id = ?").run(until, eventId);
  audit(u.id, u.id, `dose.reminder_${mode}`, "dose_event", eventId);
  revalidatePath("/thyroid");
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
  if (!input)
    redirect(clinicianRecordHref(patientId, { tab: "medication", error: "Check the medication details" }));
  applyMedication(patientId, u.id, input, "medication.clinician_amended");
  revalidatePath(`/clinician/patients/${patientId}`);
  revalidatePath("/clinician");
  redirect(clinicianRecordHref(patientId, { tab: "medication", toast: "Schedule amended" }));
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
      input.voice ? "voice transcription" : "check-in",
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

type LabRow = { code: string; text: string; value: number; unit: string; low: number | null; high: number | null; ref: string | null };

/** Used when the patient types only the value: typical adult ranges, labelled as such. Their lab's own range may differ. */
const TYPICAL_RANGE = {
  TSH: { low: 0.4, high: 4.0, ref: "0.4–4.0 (typical adult)" },
  FT4: { low: 9, high: 19, ref: "9–19 (typical adult)" },
  T3: { low: 0.9, high: 2.5, ref: "0.9–2.5 (typical adult)" },
} as const;

const STUB_RESULTS: LabRow[] = [
  { code: "TSH", text: "3.2", value: 3.2, unit: "mIU/L", low: 0.4, high: 4.0, ref: "0.4–4.0" },
  { code: "FT4", text: "14.2", value: 14.2, unit: "pmol/L", low: 9, high: 19, ref: "9–19" },
  { code: "T3", text: "1.1", value: 1.1, unit: "nmol/L", low: 0.9, high: 2.5, ref: "0.9–2.5" },
];

/**
 * There is no real extractor. Outside demo mode the patient types the values from
 * their report instead of receiving made-up ones; they confirm them afterwards as usual.
 */
function manualLab(formData: FormData): { date: string; lab: string; results: LabRow[] } | null {
  const date = String(formData.get("sampleDate") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !(Date.parse(date) <= Date.now())) return null;
  const units = { TSH: "mIU/L", FT4: "pmol/L", T3: "nmol/L" } as const;
  const results: LabRow[] = [];
  for (const code of ["TSH", "FT4", "T3"] as const) {
    const raw = String(formData.get(code.toLowerCase()) ?? "").trim().replace(",", ".");
    if (!raw) continue;
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0 || value > 1000) return null;
    const t = TYPICAL_RANGE[code];
    results.push({ code, text: String(value), value, unit: units[code], low: t.low, high: t.high, ref: t.ref });
  }
  if (results.length === 0) return null;
  const lab = String(formData.get("laboratory") ?? "").trim().slice(0, 80) || "Not stated";
  return { date, lab, results };
}

export async function uploadLab(formData: FormData) {
  const u = await requirePatient();
  if (!consume(`upload:${u.id}`, 30, 60 * 60_000).ok) {
    inc("thyrocare_rate_limited_total", "Requests rejected by the in-process limiter", { scope: "upload" });
    redirect("/records/labs/new?error=" + encodeURIComponent("Too many uploads. Try again in a little while."));
  }
  const useSample = env.demoMode && formData.get("useSample") === "1";
  const file = formData.get("file");
  const now = new Date().toISOString();
  const manual = env.demoMode ? null : manualLab(formData);
  if (!env.demoMode && !manual)
    redirect("/records/labs/new?error=" + encodeURIComponent("Enter the sample date (not in the future) and at least the TSH value"));

  let bytes: Buffer;
  let filename: string;
  let mime = "image/png";
  if (useSample) {
    bytes = fs.readFileSync(path.join(process.cwd(), "fixtures/labs/thyroid-panel-28-nov.png"));
    filename = "thyroid-panel-28-nov.png";
  } else {
    if (!file || typeof file === "string" || file.size === 0)
      redirect("/records/labs/new?error=" + encodeURIComponent("Choose a file first"));
    bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.length > 10 * 1024 * 1024)
      redirect("/records/labs/new?error=" + encodeURIComponent("File is larger than 10 MB"));
    // The browser's MIME type is only a hint; the file's own first bytes decide what it is.
    const sniffed = sniffLabFile(bytes);
    if (!sniffed) redirect("/records/labs/new?error=" + encodeURIComponent("That file is not a PNG, JPEG or PDF."));
    mime = sniffed;
    filename = file.name.replace(/[^\w.-]/g, "_");
  }

  // The demo extractor always reads the same synthetic panel. A re-upload for
  // the same sample appends a file version and a result version to that report
  // instead of creating a duplicate report with the same date.
  const SAMPLE_LAB = manual?.lab ?? "Mitte Diagnostics Berlin";
  const SAMPLE_DATE = manual?.date ?? "2026-11-28";
  const labRows = manual?.results ?? STUB_RESULTS;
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
  for (const r of labRows) ins.run(reportId, resultVersion, r.code, r.text, r.value, r.unit, r.low, r.high, r.ref);
  db.prepare("UPDATE lab_reports SET current_result_version = ?, extraction_status = 'extracted' WHERE id = ?").run(resultVersion, reportId);
  audit(u.id, u.id, "lab.uploaded", "lab_report", reportId, { result_version: resultVersion, file_version: fileVersion });
  inc("thyrocare_actions_total", "Server actions by outcome", { action: "lab_upload", outcome: "ok" });
  publish(u.id, "lab");
  revalidatePath("/records/labs/new");
  revalidatePath("/thyroid");
  revalidatePath("/records");
  redirect(
    `/records/labs/${reportId}?toast=` +
      encodeURIComponent(manual ? "Saved. Check each value against your report, then confirm" : "Demo extractor: check each value, then confirm")
  );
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
  if (!input) redirect("/care/access/new?method=direct&error=" + encodeURIComponent("Choose a clinician and an expiry."));
  const clinician = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'clinician'").get(input.clinician) as UserRow | undefined;
  if (!clinician)
    redirect("/care/access/new?method=direct&error=" + encodeURIComponent("That clinician could not be found."));
  // Summary is always included; everything else, including the right to change
  // the medication schedule, is opt-in.
  const scope: Scope[] = [
    "summary",
    ...(input.labs ? (["labs"] as const) : []),
    ...(input.originalFiles ? (["original_files"] as const) : []),
    ...(input.amend ? (["amend"] as const) : []),
  ];
  const result: GrantAccessResult = grantAccess({
    patientId: u.id,
    clinicianId: input.clinician,
    scopes: scope,
    days: input.days,
    actorId: u.id,
  });
  if (!result.ok) redirect("/care/access/new?method=direct&error=" + encodeURIComponent(result.error));
  await deliverPending(u.id, 2);
  await deliverPending(input.clinician, 2);
  inc("thyrocare_actions_total", "Server actions by outcome", { action: "share_grant", outcome: "ok" });
  publish(u.id, "access");
  revalidatePath("/care/access");
  revalidatePath("/care/access/new");
  revalidatePath("/care/updates");
  revalidatePath("/clinician");
  redirect("/care/access?toast=" + encodeURIComponent("Access granted to " + clinician.display_name));
}

export async function revokeGrant(formData: FormData) {
  const u = await requirePatient();
  const input = parse(revokeSchema, { grantId: formData.get("grantId") });
  if (!input) return;
  const grantId = input.grantId;
  const g = db.prepare("SELECT * FROM share_grants WHERE id = ? AND patient_id = ?").get(grantId, u.id) as ShareGrantRow | undefined;
  if (!g || g.revoked_at) return;
  const now = new Date().toISOString();
  db.prepare("UPDATE share_grants SET revoked_at = ?, end_reason = 'revoked' WHERE id = ?").run(now, grantId);
  audit(u.id, u.id, "share.revoked", "share_grant", grantId, { clinician_id: g.clinician_id });
  const clinicianName = (db.prepare("SELECT display_name FROM users WHERE id = ?").get(g.clinician_id) as { display_name: string } | undefined)?.display_name ?? "The clinician";
  await notifyNow({
    userId: g.clinician_id,
    kind: "revoke",
    title: "Access ended",
    body: "The patient ended access to the shared record.",
    link: "/clinician",
    dedupeKey: `grant-revoked:${grantId}`,
  });
  await notifyNow({
    userId: u.id,
    kind: "revoke",
    title: "Access ended",
    body: `You ended ${clinicianName}'s access to your record.`,
    link: "/care/access",
    dedupeKey: `grant-revoked:${grantId}:patient`,
  });
  publish(g.patient_id, "access", [g.clinician_id]);
  revalidatePath("/care/access");
  revalidatePath("/care/messages");
  revalidatePath("/care/updates");
  revalidatePath("/clinician");
  revalidatePath("/clinician/notifications");
  revalidatePath("/clinician/patients/" + g.patient_id);
  redirect("/care/access?toast=" + encodeURIComponent(`Access ended. ${clinicianName} was notified.`));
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
  redirect(clinicianRecordHref(patientId, { tab: "notes", toast: "Note saved to your own review record" }));
}

/** A clinician's own acknowledgement of a review; it is never shown to the patient. */
export async function markReviewed(formData: FormData) {
  const u = await requireClinician();
  const input = parse(reviewSchema, { patientId: formData.get("patientId") });
  if (!input) return;
  if (!canReadPatient(u.id, input.patientId, "summary")) return;
  const requestedTab = String(formData.get("tab") ?? "overview");
  audit(u.id, input.patientId, "clinician.reviewed", "patient_record", input.patientId);
  revalidatePath(`/clinician/patients/${input.patientId}`);
  revalidatePath("/clinician");
  redirect(clinicianRecordHref(input.patientId, { tab: requestedTab, toast: "Marked as reviewed" }));
}

/* ------------------------------------------------------------ care loop actions */

/**
 * Codes are shown once, in the response that creates them. Only the hash is
 * stored, so a lost code is replaced rather than recovered.
 */
export async function createPatientInvite(
  _prev: unknown,
  formData: FormData
): Promise<{ error?: string; code?: string; expiresAt?: string }> {
  const u = await requirePatient();
  if (!consume(`invite:${u.id}`, 6, 60 * 60_000).ok) return { error: "Too many codes. Try again later." };
  const input = parse(inviteSchema, {
    days: formData.get("days"),
    labs: formData.get("labs") === "on",
    originalFiles: formData.get("originalFiles") === "on",
    amend: formData.get("amend") === "on",
  });
  if (!input) return { error: "Choose an expiry and try again." };
  const scopes: Scope[] = [
    "summary",
    ...(input.labs ? (["labs"] as const) : []),
    ...(input.originalFiles ? (["original_files"] as const) : []),
    ...(input.amend ? (["amend"] as const) : []),
  ];
  const invite = createInvite({ createdBy: u.id, role: "patient", scopes, days: input.days });
  revalidatePath("/care/access");
  revalidatePath("/care/access/new");
  return { code: invite.code, expiresAt: invite.expiresAt };
}

export async function createClinicianInvite(
  _prev: unknown,
  formData: FormData
): Promise<{ error?: string; code?: string; expiresAt?: string }> {
  const u = await requireClinician();
  if (!isGrantableClinician(u.id))
    return { error: "A clinic administrator has to verify your account before you can invite patients." };
  if (!consume(`invite:${u.id}`, 6, 60 * 60_000).ok) return { error: "Too many codes. Try again later." };
  const input = parse(inviteSchema, {
    days: formData.get("days"),
    labs: formData.get("labs") === "on",
    originalFiles: formData.get("originalFiles") === "on",
    amend: false,
  });
  if (!input) return { error: "Choose an expiry and try again." };
  const scopes: Scope[] = [
    "summary",
    ...(input.labs ? (["labs"] as const) : []),
    ...(input.originalFiles ? (["original_files"] as const) : []),
  ];
  const invite = createInvite({ createdBy: u.id, role: "clinician", scopes, days: input.days });
  revalidatePath("/clinician/invite");
  return { code: invite.code, expiresAt: invite.expiresAt };
}

export async function claimInviteAction(
  _prev: unknown,
  formData: FormData
): Promise<{ error?: string }> {
  const u = await getUser();
  if (!u) redirect("/sign-in");
  if (u.role !== "patient" && u.role !== "clinician") return { error: "This account cannot claim a share code." };
  if (needsMfaEnrolment(u.id, u.role)) redirect("/mfa/setup");
  if (!consume(`claim:${u.id}`, 10, 15 * 60_000).ok) return { error: "Too many attempts. Wait a few minutes." };
  const input = parse(inviteClaimSchema, { code: formData.get("code") });
  if (!input) return { error: "Enter the code the other person gave you." };
  const result = claimInvite(input.code, { id: u.id, role: u.role });
  if (!result.ok) return { error: result.error };
  await deliverPending(u.id, 3);
  revalidatePath("/care/access");
  revalidatePath("/care/access/new");
  revalidatePath("/care/updates");
  revalidatePath("/clinician/invite");
  revalidatePath("/clinician");
  if (u.role === "patient")
    redirect("/care/access?toast=" + encodeURIComponent(`Access granted to ${result.otherName}.`));
  redirect(
    clinicianRecordHref(result.patientId, { toast: `You can now open ${result.otherName}'s record.` })
  );
}

export async function cancelShareInvite(formData: FormData) {
  const u = await getUser();
  if (!u) redirect("/sign-in");
  if (u.role !== "patient" && u.role !== "clinician") return;
  const input = parse(inviteIdSchema, { inviteId: formData.get("inviteId") });
  if (!input) return;
  cancelInvite(input.inviteId, u.id);
  const destination = u.role === "patient" ? "/care/access" : "/clinician/invite";
  revalidatePath(destination);
  if (u.role === "patient") revalidatePath("/care/access/new");
  redirect(destination + "?toast=" + encodeURIComponent("Code cancelled"));
}

export async function renewGrant(formData: FormData) {
  const u = await requirePatient();
  const input = parse(renewSchema, { grantId: formData.get("grantId"), days: formData.get("days") });
  if (!input) return;
  const g = db.prepare("SELECT * FROM share_grants WHERE id = ? AND patient_id = ?").get(input.grantId, u.id) as ShareGrantRow | undefined;
  if (!g || g.revoked_at) redirect("/care/access?error=" + encodeURIComponent("That grant can no longer be renewed."));
  const base = Math.max(Date.now(), Date.parse(g.expires_at));
  const expiresAt = new Date(base + input.days * 864e5).toISOString();
  db.prepare("UPDATE share_grants SET expires_at = ?, renewed_at = ? WHERE id = ?").run(expiresAt, new Date().toISOString(), g.id);
  audit(u.id, u.id, "share.renewed", "share_grant", g.id, { days: input.days });
  const clinicianName = (db.prepare("SELECT display_name FROM users WHERE id = ?").get(g.clinician_id) as { display_name: string } | undefined)?.display_name ?? "Your clinician";
  await notifyNow({
    userId: g.clinician_id,
    kind: "renewal",
    title: "Access renewed",
    body: `Access to the record was extended by ${input.days} day${input.days === 1 ? "" : "s"}.`,
    link: `/clinician/patients/${g.patient_id}`,
    dedupeKey: `grant-renewed:${g.id}:${expiresAt}`,
  });
  publish(u.id, "access");
  revalidatePath("/care/access");
  revalidatePath("/care/updates");
  revalidatePath("/clinician");
  revalidatePath("/clinician/notifications");
  redirect("/care/access?toast=" + encodeURIComponent(`Access extended. ${clinicianName} was notified.`));
}

export async function requestRenewal(formData: FormData) {
  const u = await requireClinician();
  const input = parse(revokeSchema, { grantId: formData.get("grantId") });
  if (!input) return;
  const g = db.prepare("SELECT * FROM share_grants WHERE id = ? AND clinician_id = ?").get(input.grantId, u.id) as ShareGrantRow | undefined;
  if (!g || g.revoked_at) return;
  const requestedTab = String(formData.get("tab") ?? "overview");
  const day = new Date().toISOString().slice(0, 10);
  await notifyNow({
    userId: g.patient_id,
    kind: "renewal",
    title: "Renewal requested",
    body: `${u.display_name} asked you to renew access to the record.`,
    link: "/care/access",
    dedupeKey: `renew-request:${g.id}:${day}`,
  });
  audit(u.id, g.patient_id, "share.renewal_requested", "share_grant", g.id);
  revalidatePath(`/clinician/patients/${g.patient_id}`);
  revalidatePath("/care/updates");
  redirect(clinicianRecordHref(g.patient_id, { tab: requestedTab, toast: "Renewal request sent to the patient" }));
}

export type SendResult = { ok?: true; error?: string };

export async function sendPatientMessage(_prev: SendResult | null, formData: FormData): Promise<SendResult> {
  const u = await requireClinician();
  const input = parse(messageSchema, { patientId: formData.get("patientId"), body: formData.get("body") });
  if (!input) return { error: "Write a message first." };
  const grant = canReadPatient(u.id, input.patientId, "summary") ? activeGrant(u.id, input.patientId) : null;
  if (!grant) return { error: "You no longer have access to this patient." };
  sendMessage({ patientId: input.patientId, clinicianId: u.id, grantId: grant.id, body: input.body });
  await deliverPending(input.patientId, 2);
  revalidatePath(`/clinician/patients/${input.patientId}`);
  revalidatePath("/clinician/messages");
  return { ok: true };
}

export async function replyToClinicianAction(_prev: SendResult | null, formData: FormData): Promise<SendResult> {
  const u = await requirePatient();
  const input = parse(patientReplySchema, { clinicianId: formData.get("clinicianId"), body: formData.get("body") });
  if (!input) return { error: "Write a reply first." };
  const grant = activeGrant(input.clinicianId, u.id);
  if (!grant) return { error: "That clinician no longer has access." };
  replyToClinician({ patientId: u.id, clinicianId: input.clinicianId, grantId: grant.id, body: input.body });
  await deliverPending(input.clinicianId, 2);
  revalidatePath("/care/messages");
  revalidatePath("/clinician/messages");
  return { ok: true };
}

export async function markClinicianMessagesRead(formData: FormData) {
  const u = await requireClinician();
  const input = parse(clinicianReadSchema, { patientId: formData.get("patientId") });
  if (!input) return;
  if (!canReadPatient(u.id, input.patientId, "summary")) return;
  const count = markMessagesReadByClinician(input.patientId, u.id);
  await deliverPending(input.patientId, 2);
  revalidatePath(`/clinician/patients/${input.patientId}`);
  revalidatePath("/clinician/messages");
  void count;
}

export async function setGrantRoleAction(formData: FormData) {
  const u = await requirePatient();
  const input = parse(grantRoleSchema, { grantId: formData.get("grantId"), role: formData.get("role") });
  if (!input) return;
  const changed = setGrantRole(u.id, input.grantId, input.role);
  if (!changed) redirect("/care/access?error=" + encodeURIComponent("That grant is no longer active."));
  audit(u.id, u.id, "share.role_changed", "share_grant", input.grantId, { role: input.role });
  revalidatePath("/care/access");
  redirect("/care/access?toast=" + encodeURIComponent("Care-team role saved"));
}

export async function markPatientMessagesRead(formData?: FormData) {
  const u = await requirePatient();
  const rawClinicianId = Number(formData?.get("clinicianId"));
  const clinicianId = Number.isInteger(rawClinicianId) && rawClinicianId > 0 ? rawClinicianId : undefined;
  const result = markMessagesRead(u.id, clinicianId);
  for (const clinicianId of result.clinicianIds) await deliverPending(clinicianId, 2);
  revalidatePath("/care/messages");
}

export async function createAppointmentAction(formData: FormData) {
  const u = await requirePatient();
  const input = parse(appointmentSchema, {
    clinician: formData.get("clinician") ?? "",
    date: formData.get("date"),
    time: formData.get("time"),
    note: formData.get("note") ?? "",
  });
  if (!input) redirect("/prepare/visits/new?error=" + encodeURIComponent("Pick a date and time for the visit."));
  const at = doseInstantOn(input.date, input.time, patientTimezone(u.id));
  if (!at || at.getTime() < Date.now() - 60_000)
    redirect("/prepare/visits/new?error=" + encodeURIComponent("Choose a date and time in the future."));
  if (input.clinician && !activeGrant(input.clinician, u.id))
    redirect("/prepare/visits/new?error=" + encodeURIComponent("That clinician does not currently have access."));
  const id = createAppointment({
    patientId: u.id,
    clinicianId: input.clinician,
    scheduledFor: at.toISOString(),
    note: input.note,
  });
  if (input.clinician) await deliverPending(input.clinician, 2);
  revalidatePath("/prepare");
  revalidatePath("/prepare/visits");
  revalidatePath("/prepare/visits/new");
  if (input.clinician) {
    revalidatePath("/clinician");
    revalidatePath("/clinician/notifications");
    revalidatePath(`/clinician/patients/${u.id}`);
  }
  redirect(`/prepare/visits?toast=${encodeURIComponent("Visit added")}&appt=${id}`);
}

export async function completeAppointmentAction(formData: FormData) {
  const u = await requireClinician();
  const input = parse(appointmentCompleteSchema, {
    appointmentId: formData.get("appointmentId"),
    note: formData.get("note"),
  });
  if (!input) return;
  const appt = db.prepare("SELECT * FROM appointments WHERE id = ?").get(input.appointmentId) as
    | { patient_id: number; clinician_id: number | null }
    | undefined;
  if (!appt || !canReadPatient(u.id, appt.patient_id, "summary")) return;
  // Another clinician's visit stays theirs to close; an unassigned visit may be closed by any granted clinician.
  if (appt.clinician_id !== null && appt.clinician_id !== u.id) return;
  const result = completeAppointment(input.appointmentId, u.id, input.note);
  if (result) await deliverPending(result.patientId, 2);
  revalidatePath(`/clinician/patients/${appt.patient_id}`);
  revalidatePath("/clinician");
  revalidatePath("/care/updates");
  redirect(clinicianRecordHref(appt.patient_id, { tab: "visits", toast: "Visit note saved" }));
}

export async function verifyClinician(formData: FormData) {
  const u = await requireClinicAdmin();
  const input = parse(verifyClinicianSchema, { userId: formData.get("userId"), licenseId: formData.get("licenseId") });
  if (!input) redirect("/clinic-admin?tab=staff&error=fields");
  const clinic = clinicOf(u.id);
  if (!clinic) redirect("/clinic-admin?error=noclinic");
  const staff = db
    .prepare("SELECT u.display_name FROM clinician_profiles cp JOIN users u ON u.id = cp.user_id WHERE cp.user_id = ? AND cp.clinic_id = ? AND u.role = 'clinician'")
    .get(input.userId, clinic.id) as { display_name: string } | undefined;
  if (!staff) redirect("/clinic-admin?tab=staff&error=fields");
  const check = await verifyRegistration({ name: staff.display_name, licenseId: input.licenseId });
  if (!check.verified) redirect("/clinic-admin?tab=staff&error=verification");
  const now = new Date().toISOString();
  // Verification is the clinic's attestation (or the registry's), and it also activates an invited account.
  db.prepare(
    `UPDATE clinician_profiles SET verification_status='verified', license_id=?, verified_at=?, account_status='active',
       verification_source=?, verification_reference=?
     WHERE user_id = ? AND clinic_id = ?`
  ).run(input.licenseId, now, check.source, check.reference, input.userId, clinic.id);
  audit(u.id, null, "clinician.verified", "user", input.userId, { clinic_id: clinic.id, source: check.source });
  revalidatePath("/clinic-admin");
  revalidatePath("/clinician");
  const name = (db.prepare("SELECT display_name FROM users WHERE id = ?").get(input.userId) as { display_name: string } | undefined)?.display_name ?? "Clinician";
  redirect("/clinic-admin?tab=staff&toast=" + encodeURIComponent(`${name} is verified and can now be granted access.`));
}

export async function markAllNotificationsRead() {
  const u = await getUser();
  if (!u) redirect("/sign-in");
  markNotificationsRead(u.id, { excludeKinds: ["message"] });
  revalidatePath("/care/updates");
  revalidatePath("/care/access");
  revalidatePath("/clinician/notifications");
  revalidatePath("/clinician");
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
  if (!input) redirect("/clinic-admin?tab=invite&error=fields");
  const clinic = clinicOf(u.id);
  if (!clinic) redirect("/clinic-admin?error=noclinic");
  if (db.prepare("SELECT 1 FROM users WHERE lower(email) = ?").get(input.email))
    redirect("/clinic-admin?tab=invite&error=exists");

  const res = db.prepare("INSERT INTO users (email, role, display_name) VALUES (?, 'clinician', ?)").run(input.email, input.displayName);
  const id = Number(res.lastInsertRowid);
  db.prepare("INSERT INTO clinician_profiles (user_id, clinic, title, clinic_id, account_status) VALUES (?,?,?,?,'invited')").run(
    id,
    clinic.name,
    input.title,
    clinic.id
  );
  const token = await sendResetLink(id, input.email, 72);
  audit(u.id, null, "staff.invited", "user", id, { clinic_id: clinic.id });
  const dev = env.resetWebhookUrl || hasEmailProvider() ? "" : `&dev=${encodeURIComponent(token)}`;
  redirect(`/clinic-admin?tab=invite&invited=${encodeURIComponent(input.email)}${dev}`);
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
  revalidatePath("/clinician");
  redirect(
    "/clinic-admin?tab=staff&toast=" +
      encodeURIComponent(input.status === "suspended" ? "Account suspended" : "Account reactivated")
  );
}

export async function updateClinic(formData: FormData) {
  const u = await requireClinicAdmin();
  const input = parse(clinicSettingsSchema, { name: formData.get("name"), timezone: formData.get("timezone") });
  if (!input) redirect("/clinic-admin?tab=clinic&error=fields");
  const clinic = clinicOf(u.id);
  if (!clinic) redirect("/clinic-admin?error=noclinic");
  db.prepare("UPDATE clinics SET name = ?, timezone = ? WHERE id = ?").run(input.name, input.timezone, clinic.id);
  // The clinician header reads the denormalised name; keep the two in step.
  db.prepare("UPDATE clinician_profiles SET clinic = ? WHERE clinic_id = ?").run(input.name, clinic.id);
  audit(u.id, null, "clinic.settings_updated", "clinic", clinic.id, { timezone: input.timezone });
  revalidatePath("/clinic-admin");
  revalidatePath("/clinician");
  redirect("/clinic-admin?tab=clinic&toast=" + encodeURIComponent("Clinic settings saved"));
}

/** System administrators create the account that runs a clinic; the invitee sets their own password. */
export async function createClinicAdmin(formData: FormData) {
  const u = await requireSystemAdmin();
  const input = parse(clinicAdminCreateSchema, {
    displayName: formData.get("displayName"),
    email: formData.get("email"),
    clinicId: formData.get("clinicId"),
  });
  if (!input) redirect("/system-admin?tab=onboarding&error=fields");
  const clinic = db.prepare("SELECT id, name FROM clinics WHERE id = ?").get(input.clinicId) as { id: number; name: string } | undefined;
  if (!clinic) redirect("/system-admin?tab=onboarding&error=noclinic");
  if (db.prepare("SELECT 1 FROM users WHERE lower(email) = ?").get(input.email))
    redirect("/system-admin?tab=onboarding&error=exists");

  const res = db.prepare("INSERT INTO users (email, role, display_name) VALUES (?, 'clinic_admin', ?)").run(input.email, input.displayName);
  const id = Number(res.lastInsertRowid);
  db.prepare("INSERT INTO clinician_profiles (user_id, clinic, title, clinic_id, account_status) VALUES (?,?,?,?,'active')").run(
    id,
    clinic.name,
    "Clinic administrator",
    clinic.id
  );
  const token = await sendResetLink(id, input.email, 72);
  audit(u.id, null, "admin.clinic_admin_created", "user", id, { clinic_id: clinic.id });
  revalidatePath("/system-admin");
  const dev = env.resetWebhookUrl || hasEmailProvider() ? "" : `&dev=${encodeURIComponent(token)}`;
  redirect(`/system-admin?tab=onboarding&invited=${encodeURIComponent(input.email)}${dev}`);
}

/** A hospital or clinic starts here: the system administrator adds it, then creates its administrator. */
/** Public: a clinic or hospital asks to be onboarded. A system administrator reviews it. */
export async function requestClinicAccess(formData: FormData) {
  // Honeypot: real people never see or fill this field.
  if (String(formData.get("website") ?? "")) redirect("/request-access?sent=1");
  const input = parse(accessRequestSchema, {
    name: formData.get("name"),
    email: formData.get("email"),
    organisation: formData.get("organisation"),
    roleTitle: formData.get("roleTitle") ?? "",
    message: formData.get("message") ?? "",
  });
  if (!input) redirect("/request-access?error=fields");
  if (!consume(`access-request:${input.email}`, 3, 60 * 60_000).ok || !consume("access-request:all", 60, 60 * 60_000).ok)
    redirect("/request-access?error=throttled");
  const res = db
    .prepare("INSERT INTO access_requests (name, email, organisation, role_title, message, created_at) VALUES (?,?,?,?,?,?)")
    .run(input.name, input.email, input.organisation, input.roleTitle || null, input.message || null, new Date().toISOString());
  audit(null, null, "access.requested", "access_request", Number(res.lastInsertRowid), { organisation: input.organisation });
  redirect("/request-access?sent=1");
}

export async function markRequestHandled(formData: FormData) {
  const u = await requireSystemAdmin();
  const requestId = Number(formData.get("requestId"));
  if (!Number.isInteger(requestId) || requestId <= 0) redirect("/system-admin?tab=requests");
  db.prepare("UPDATE access_requests SET handled_at = ?, handled_by = ? WHERE id = ? AND handled_at IS NULL").run(
    new Date().toISOString(),
    u.id,
    requestId
  );
  audit(u.id, null, "admin.request_handled", "access_request", requestId);
  revalidatePath("/system-admin");
  redirect("/system-admin?tab=requests&toast=" + encodeURIComponent("Marked as handled"));
}

export async function createClinic(formData: FormData) {
  const u = await requireSystemAdmin();
  const input = parse(clinicSettingsSchema, { name: formData.get("name"), timezone: formData.get("timezone") });
  if (!input) redirect("/system-admin?tab=onboarding&error=clinicfields");
  if (db.prepare("SELECT 1 FROM clinics WHERE lower(name) = lower(?)").get(input.name))
    redirect("/system-admin?tab=onboarding&error=clinicexists");
  const res = db.prepare("INSERT INTO clinics (name, timezone) VALUES (?, ?)").run(input.name, input.timezone);
  audit(u.id, null, "admin.clinic_created", "clinic", Number(res.lastInsertRowid));
  revalidatePath("/system-admin");
  redirect(
    "/system-admin?tab=onboarding&toast=" + encodeURIComponent(`${input.name} added. Now create its administrator below.`)
  );
}

/** A clinic administrator issues a fresh setup link for a clinician who has not set a password yet. */
export async function resendStaffLink(formData: FormData) {
  const u = await requireClinicAdmin();
  const clinic = clinicOf(u.id);
  const userId = Number(formData.get("userId"));
  const row = db
    .prepare(
      "SELECT u.id, u.email FROM users u JOIN clinician_profiles p ON p.user_id = u.id WHERE u.id = ? AND p.clinic_id = ? AND u.role = 'clinician' AND p.account_status = 'invited'"
    )
    .get(userId, clinic?.id ?? -1) as { id: number; email: string } | undefined;
  if (!row) redirect("/clinic-admin?tab=staff&error=fields");
  const token = await sendResetLink(row.id, row.email, 72);
  audit(u.id, null, "staff.link_reissued", "user", row.id, { clinic_id: clinic?.id });
  const dev = env.resetWebhookUrl || hasEmailProvider() ? "" : `&dev=${encodeURIComponent(token)}`;
  redirect(`/clinic-admin?tab=staff&invited=${encodeURIComponent(row.email)}${dev}`);
}
