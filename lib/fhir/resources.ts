import { db } from "@/lib/db";
import { administrations, currentResults, type ResultRow } from "@/lib/queries";
import { HEART_RATE, recentReadings } from "@/lib/sensor";
import type { LabReportRow, MedicationRow, PatientProfileRow, UserRow } from "@/lib/types";
import {
  bundleResource,
  diagnosticReportResource,
  medicationAdministrationResource,
  medicationRequestResource,
  observationResource,
  patientResource,
  sensorObservationResource,
  type BundleEntry,
} from "./mappers";

export type FhirKind =
  | "Patient"
  | "Observation"
  | "DiagnosticReport"
  | "MedicationRequest"
  | "MedicationAdministration"
  | "Bundle";

export type Resource = { resourceType: string; id?: string; [key: string]: unknown };

const user = (id: number) =>
  db.prepare("SELECT id,email,role,display_name FROM users WHERE id = ? AND role = 'patient'").get(id) as UserRow | undefined;

const profile = (id: number) =>
  db.prepare("SELECT * FROM patient_profiles WHERE user_id = ?").get(id) as PatientProfileRow | undefined;

export function patientRecord(patientId: number): { user: UserRow; profile?: PatientProfileRow } | null {
  const row = user(patientId);
  return row ? { user: row, profile: profile(patientId) } : null;
}

/** Lab results plus wearable vital signs, newest sensors capped at 100. */
export function observations(patientId: number): Resource[] {
  return [
    ...currentResults(patientId).map(observationResource),
    ...recentReadings(patientId, HEART_RATE, 100).map(sensorObservationResource),
  ];
}

export function reports(patientId: number): Resource[] {
  const rows = db
    .prepare("SELECT * FROM lab_reports WHERE patient_id = ? ORDER BY sample_date ASC, id ASC")
    .all(patientId) as LabReportRow[];
  const results = currentResults(patientId);
  return rows.map((report) => diagnosticReportResource(report, results.filter((r) => r.report_id === report.id)));
}

export function medicationRequests(patientId: number): Resource[] {
  const rows = db
    .prepare(
      `SELECT m.*, s.times_json FROM medications m
       LEFT JOIN medication_schedules s ON s.medication_id = m.id
       WHERE m.patient_id = ? ORDER BY m.id`
    )
    .all(patientId) as (MedicationRow & { times_json: string | null })[];
  return rows.map((med) => {
    let times: string[] = [];
    try {
      const parsed = JSON.parse(med.times_json ?? "[]");
      if (Array.isArray(parsed)) times = parsed.map(String);
    } catch {
      times = [];
    }
    return medicationRequestResource(med, times);
  });
}

export function medicationAdministrations(patientId: number): Resource[] {
  return administrations(patientId).map(medicationAdministrationResource);
}

export function searchBundle(kind: Exclude<FhirKind, "Patient" | "Bundle">, resources: Resource[]) {
  return bundleFor("searchset", resources.map((resource) => ({ fullUrl: `${kind}/${resource.id}`, resource, search: { mode: "match" } })));
}

function bundleFor(type: string, entry: Record<string, unknown>[]) {
  return { ...bundleResource(entry as BundleEntry[]), type };
}

/** Everything a person holds, in one exportable document. */
export function collectionBundle(patientId: number) {
  const record = patientRecord(patientId);
  if (!record) return null;
  const entries: Record<string, unknown>[] = [
    { fullUrl: `Patient/${record.user.id}`, resource: patientResource(record.user, record.profile) },
  ];
  const groups: [string, Resource[]][] = [
    ["Observation", observations(patientId)],
    ["DiagnosticReport", reports(patientId)],
    ["MedicationRequest", medicationRequests(patientId)],
    ["MedicationAdministration", medicationAdministrations(patientId)],
  ];
  for (const [kind, resources] of groups) {
    for (const resource of resources) entries.push({ fullUrl: `${kind}/${resource.id}`, resource });
  }
  return { ...bundleResource(entries as BundleEntry[]), type: "collection" };
}

export function reportFor(patientId: number, reportId: number): Resource | null {
  const report = db
    .prepare("SELECT * FROM lab_reports WHERE id = ? AND patient_id = ?")
    .get(reportId, patientId) as LabReportRow | undefined;
  if (!report) return null;
  const results = currentResults(patientId).filter((r: ResultRow) => r.report_id === reportId);
  return diagnosticReportResource(report, results);
}
