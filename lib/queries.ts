import { db } from "./db";
import { doseInstantOn } from "./schedule";
import { DEFAULT_TZ } from "./when";
import type {
  LabReportRow,
  MedicationRow,
  PatientProfileRow,
  SymptomEntryRow,
  SymptomItemRow,
  UserRow,
} from "./types";

export const localDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Calendar date in the patient's own timezone. */
export const localDateIn = (d: Date, tz = "Europe/Berlin") =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(d);

export function patientTimezone(patientId: number) {
  const row = db.prepare("SELECT timezone FROM patient_profiles WHERE user_id = ?").get(patientId) as { timezone?: string } | undefined;
  return row?.timezone ?? "Europe/Berlin";
}

/** Clinicians read their own appointments and notices on their clinic's clock. */
export function clinicianTimezone(clinicianId: number) {
  const row = db
    .prepare("SELECT c.timezone FROM clinician_profiles p JOIN clinics c ON c.id = p.clinic_id WHERE p.user_id = ?")
    .get(clinicianId) as { timezone?: string } | undefined;
  return row?.timezone ?? DEFAULT_TZ;
}

export { fmtDate } from "./when";

export const fmtDateLong = (d: Date) =>
  d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

/** The medication with its current schedule: not ended, newest version first. */
export function getMedication(patientId: number) {
  const today = localDateIn(new Date(), patientTimezone(patientId));
  return db
    .prepare(
      `SELECT m.*, s.id AS schedule_id, s.times_json, s.start_date, s.end_date, s.version AS schedule_version
       FROM medications m JOIN medication_schedules s ON s.medication_id = m.id
       WHERE m.patient_id = ? AND (s.end_date IS NULL OR s.end_date >= ?)
       ORDER BY s.version DESC, s.id DESC LIMIT 1`
    )
    .get(patientId, today) as
    | {
        id: number;
        name: string;
        dose_value: number;
        dose_unit: string;
        instructions: string;
        source: string | null;
        verification_status: string;
        schedule_id: number;
        times_json: string;
        start_date: string | null;
        end_date: string | null;
        schedule_version: number;
      }
    | undefined;
}

/** Materialise today's dose rows from the active schedule; ids stay stable across calls. */
export function ensureDoseToday(patientId: number) {
  const med = getMedication(patientId);
  if (!med || !med.start_date) return;
  const tz = patientTimezone(patientId);
  const today = localDateIn(new Date(), tz);
  if (med.start_date > today || (med.end_date && med.end_date < today)) return;
  const exists = db.prepare("SELECT id FROM dose_events WHERE schedule_id = ? AND scheduled_at = ?");
  const insert = db.prepare(
    "INSERT INTO dose_events (schedule_id,patient_id,scheduled_at,response_status,recorded_at) VALUES (?,?,?,'unanswered',?)"
  );
  const now = new Date().toISOString();
  for (const hhmm of JSON.parse(med.times_json) as string[]) {
    const at = doseInstantOn(today, hhmm, tz);
    if (at && !exists.get(med.schedule_id, at.toISOString())) {
      insert.run(med.schedule_id, patientId, at.toISOString(), now);
    }
  }
}

export function getDoseToday(patientId: number) {
  const tz = patientTimezone(patientId);
  const today = localDateIn(new Date(), tz);
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  const tomorrow = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  const from = doseInstantOn(today, "00:00", tz);
  const to = doseInstantOn(tomorrow, "00:00", tz);
  if (!from || !to) return undefined;
  return db
    .prepare(
      `SELECT * FROM dose_events WHERE patient_id = ? AND scheduled_at >= ? AND scheduled_at < ? ORDER BY scheduled_at LIMIT 1`
    )
    .get(patientId, from.toISOString(), to.toISOString()) as
    | { id: number; scheduled_at: string; response_status: string | null; responded_at: string | null; snoozed_until: string | null }
    | undefined;
}

/**
 * Latest current value. Defaults to patient-confirmed rows only so an
 * extraction nobody has checked is never presented as a result.
 */
export function latestResult(patientId: number, code = "TSH", confirmedOnly = true) {
  return db
    .prepare(
      `SELECT r.test_code, r.value_text, r.unit, r.ref_text, r.version, lr.sample_date, lr.id AS report_id
       FROM lab_results r JOIN lab_reports lr ON lr.id = r.report_id
       WHERE lr.patient_id = ? AND r.test_code = ? AND r.is_current = 1
         ${confirmedOnly ? "AND r.confirmed_at IS NOT NULL" : ""}
       ORDER BY lr.sample_date DESC, r.version DESC, r.id DESC LIMIT 1`
    )
    .get(patientId, code) as
    | { test_code: string; value_text: string; unit: string; ref_text: string; version: number; sample_date: string; report_id: number }
    | undefined;
}

/** Latest current value that the patient has not confirmed yet. */
export function pendingResult(patientId: number, code = "TSH") {
  return db
    .prepare(
      `SELECT r.test_code, r.value_text, r.unit, r.ref_text, r.version, lr.sample_date, lr.id AS report_id
       FROM lab_results r JOIN lab_reports lr ON lr.id = r.report_id
       WHERE lr.patient_id = ? AND r.test_code = ? AND r.is_current = 1 AND r.confirmed_at IS NULL
       ORDER BY lr.sample_date DESC, r.version DESC, r.id DESC LIMIT 1`
    )
    .get(patientId, code) as
    | { test_code: string; value_text: string; unit: string; ref_text: string; version: number; sample_date: string; report_id: number }
    | undefined;
}

export type TrendPoint = { date: string; value: number; valueText: string };
export type Trend = { code: string; unit: string; points: TrendPoint[]; refLow: number | null; refHigh: number | null };

/** Confirmed current values grouped by test + unit. One series per unit. */
export function labTrends(patientId: number): Trend[] {
  const rows = db
    .prepare(
      `SELECT r.test_code, r.unit, r.value_num, r.value_text, r.ref_low, r.ref_high, r.version, lr.sample_date
       FROM lab_results r JOIN lab_reports lr ON lr.id = r.report_id
       WHERE lr.patient_id = ? AND r.is_current = 1 AND r.confirmed_at IS NOT NULL AND r.value_num IS NOT NULL
       ORDER BY lr.sample_date ASC, r.version ASC`
    )
    .all(patientId) as {
      test_code: string;
      unit: string;
      value_num: number;
      value_text: string;
      ref_low: number | null;
      ref_high: number | null;
      version: number;
      sample_date: string;
    }[];

  // One point per sample date: keep the highest result version.
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    const key = `${r.test_code}|${r.unit}|${r.sample_date}`;
    const prev = latest.get(key);
    if (!prev || r.version >= prev.version) latest.set(key, r);
  }

  const groups = new Map<string, Trend>();
  for (const r of latest.values()) {
    const key = `${r.test_code}|${r.unit}`;
    const g = groups.get(key) ?? { code: r.test_code, unit: r.unit, points: [], refLow: null, refHigh: null };
    g.refLow = r.ref_low;
    g.refHigh = r.ref_high;
    g.points.push({ date: r.sample_date, value: r.value_num, valueText: r.value_text });
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => ({ ...g, points: g.points.sort((a, b) => (a.date < b.date ? -1 : 1)) }));
}

export type ResultRow = {
  id: number;
  report_id: number;
  test_code: string;
  value_text: string | null;
  value_num: number | null;
  unit: string | null;
  ref_low: number | null;
  ref_high: number | null;
  ref_text: string | null;
  confirmed_at: string | null;
  sample_date: string;
  laboratory_name: string | null;
  extraction_status: string | null;
  patient_id: number;
};

/** Every current lab result for a patient, with its report's date and lab name. */
export function currentResults(patientId: number): ResultRow[] {
  return db
    .prepare(
      `SELECT r.*, lr.sample_date, lr.laboratory_name, lr.extraction_status, lr.patient_id
       FROM lab_results r JOIN lab_reports lr ON lr.id = r.report_id
       WHERE lr.patient_id = ? AND r.is_current = 1
       ORDER BY lr.sample_date ASC, r.version ASC, r.id ASC`
    )
    .all(patientId) as ResultRow[];
}

export type AdministrationRow = {
  id: number;
  patient_id: number;
  scheduled_at: string;
  response_status: string;
  responded_at: string | null;
  reason: string | null;
  medication_name: string;
  dose_value: number | null;
  dose_unit: string | null;
};

/** Dose events that record an actual response, joined to their medication. */
export function administrations(patientId: number): AdministrationRow[] {
  return db
    .prepare(
      `SELECT e.id, e.patient_id, e.scheduled_at, e.response_status, e.responded_at, e.reason,
              m.name AS medication_name, m.dose_value, m.dose_unit
       FROM dose_events e
       JOIN medication_schedules s ON s.id = e.schedule_id
       JOIN medications m ON m.id = s.medication_id
       WHERE e.patient_id = ? AND e.response_status <> 'unanswered'
       ORDER BY e.scheduled_at ASC, e.id ASC`
    )
    .all(patientId) as AdministrationRow[];
}

export function weekStrip(patientId: number) {
  const rows = db
    .prepare("SELECT DISTINCT local_date FROM symptom_entries WHERE patient_id = ? ORDER BY local_date")
    .all(patientId) as { local_date: string }[];
  const done = new Set(rows.map((r) => r.local_date));
  const days: { key: string; label: string; num: number; done: boolean; today: boolean }[] = [];
  const now = new Date();
  const tz = patientTimezone(patientId);
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const key = localDateIn(d, tz);
    days.push({
      key,
      label: d.toLocaleDateString("en-GB", { weekday: "short", timeZone: tz }).slice(0, 2),
      num: Number(key.slice(8)),
      done: done.has(key),
      today: i === 0,
    });
  }
  return days;
}

export function latestEntry(patientId: number) {
  const e = db
    .prepare("SELECT * FROM symptom_entries WHERE patient_id = ? ORDER BY captured_at DESC LIMIT 1")
    .get(patientId) as SymptomEntryRow | undefined;
  if (!e) return null;
  const items = db.prepare("SELECT * FROM symptom_items WHERE entry_id = ?").all(e.id) as SymptomItemRow[];
  return { ...e, items };
}

export function patientOverview(patientId: number) {
  const profile = db.prepare("SELECT * FROM patient_profiles WHERE user_id = ?").get(patientId) as PatientProfileRow | undefined;
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(patientId) as UserRow | undefined;
  const meds = db.prepare("SELECT * FROM medications WHERE patient_id = ? ORDER BY id").all(patientId) as MedicationRow[];
  const entries = db
    .prepare("SELECT * FROM symptom_entries WHERE patient_id = ? ORDER BY captured_at DESC LIMIT 200")
    .all(patientId) as SymptomEntryRow[];
  const items = entries.length
    ? (db
        .prepare(`SELECT * FROM symptom_items WHERE entry_id IN (${entries.map(() => "?").join(",")})`)
        .all(...entries.map((e) => e.id)) as SymptomItemRow[])
    : [];
  const reports = db
    .prepare("SELECT * FROM lab_reports WHERE patient_id = ? ORDER BY sample_date DESC")
    .all(patientId) as LabReportRow[];
  return { user, profile, meds, entries: entries.map((e) => ({ ...e, items: items.filter((i) => i.entry_id === e.id) })), reports };
}
