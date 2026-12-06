/**
 * Row shapes for the SQLite tables. `node:sqlite` returns plain objects with no
 * static types, so queries cast to these once instead of leaking `any`.
 */

export type Role = "patient" | "clinician" | "clinic_admin" | "system_admin";

export type UserRow = {
  id: number;
  email: string;
  role: Role;
  display_name: string;
};

export type PatientProfileRow = {
  user_id: number;
  condition: "hypo" | "hyper" | null;
  condition_source: string | null;
  timezone: string;
  date_of_birth: string | null;
  language: string | null;
  clinic: string | null;
  contact_pref: string | null;
  consent_at: string | null;
  setup_complete: number;
};

export type ClinicianProfileRow = {
  user_id: number;
  clinic: string | null;
  title: string | null;
  clinic_id: number | null;
  account_status: string | null;
};

export type MedicationRow = {
  id: number;
  patient_id: number;
  name: string;
  dose_value: number | null;
  dose_unit: string | null;
  instructions: string | null;
  source: string | null;
  verification_status: string | null;
  created_at: string | null;
};

export type DoseEventRow = {
  id: number;
  schedule_id: number;
  patient_id: number;
  scheduled_at: string;
  response_status: "taken" | "missed" | "delayed" | "skipped" | "unanswered";
  responded_at: string | null;
  reason: string | null;
  recorded_at: string | null;
};

export type SymptomEntryRow = {
  id: number;
  patient_id: number;
  captured_at: string;
  local_date: string | null;
  source: string | null;
  note: string | null;
  status: string | null;
  red_flag_level: string | null;
  context_text: string | null;
};

export type SymptomItemRow = {
  id: number;
  entry_id: number;
  symptom_code: string | null;
  label: string | null;
  severity: string | null;
  onset_text: string | null;
  duration_text: string | null;
  trend: string | null;
  med_relationship: string | null;
};

export type LabReportRow = {
  id: number;
  patient_id: number;
  laboratory_name: string | null;
  sample_date: string;
  uploaded_at: string | null;
  extraction_status: string | null;
  current_result_version: number;
};

export type LabFileRow = {
  id: number;
  report_id: number;
  version: number;
  filename: string | null;
  mime: string | null;
  storage_path: string;
  sha256: string | null;
  uploaded_at: string | null;
  is_original: number;
  encrypted?: number | null;
  iv?: string | null;
};

export type LabResultRow = {
  id: number;
  report_id: number;
  version: number;
  test_code: string;
  value_text: string | null;
  value_num: number | null;
  unit: string | null;
  ref_low: number | null;
  ref_high: number | null;
  ref_text: string | null;
  confirmed_at: string | null;
  is_current: number;
};

export type ShareGrantRow = {
  id: number;
  patient_id: number;
  clinician_id: number;
  scope_json: string;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
};

export type ClinicianNoteRow = {
  id: number;
  patient_id: number;
  clinician_id: number;
  grant_id: number | null;
  note: string | null;
  review_state: string | null;
  created_at: string | null;
};
