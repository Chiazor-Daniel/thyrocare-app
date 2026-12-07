import type { AdministrationRow, ResultRow } from "@/lib/queries";
import type { SensorReading } from "@/lib/sensor";
import type { LabReportRow, MedicationRow, PatientProfileRow, UserRow } from "@/lib/types";

/** LOINC codes for the thyroid panel. Unknown codes stay text-only rather than guessed. */
const LOINC: Record<string, { code: string; display: string }> = {
  TSH: { code: "3016-3", display: "Thyrotropin [Units/volume] in Serum or Plasma" },
  FT4: { code: "3024-7", display: "Thyroxine (T4) free [Moles/volume] in Serum or Plasma" },
  T3: { code: "3051-0", display: "Triiodothyronine [Moles/volume] in Serum or Plasma" },
};

/** Report units mapped to their UCUM code; anything else keeps the printed unit as its code. */
const UCUM: Record<string, string> = {
  "mIU/L": "m[IU]/L",
  "µIU/mL": "m[IU]/mL",
  "ng/dL": "ng/dL",
  "pmol/L": "pmol/L",
  "nmol/L": "nmol/L",
  mcg: "ug",
  mg: "mg",
};

export const ucum = (unit: string) => UCUM[unit] ?? unit;

const quantity = (value: number, unit: string | null) => ({
  value,
  unit: unit ?? undefined,
  system: "http://unitsofmeasure.org",
  code: unit ? ucum(unit) : undefined,
});

export function patientResource(user: UserRow, profile?: PatientProfileRow) {
  const parts = user.display_name.trim().split(/\s+/);
  return {
    resourceType: "Patient",
    id: String(user.id),
    identifier: [{ system: "urn:thyrocare:patient", value: String(user.id) }],
    active: true,
    name: [
      {
        use: "official",
        family: parts.length > 1 ? parts[parts.length - 1] : undefined,
        given: parts.length > 1 ? parts.slice(0, -1) : parts,
      },
    ],
    telecom: [{ system: "email", value: user.email }],
    extension: [
      {
        url: "urn:thyrocare:profile:condition",
        valueCodeableConcept: { text: conditionLabel(profile?.condition) },
      },
    ],
  };
}

function conditionLabel(condition: PatientProfileRow["condition"] | undefined) {
  if (condition === "hypo") return "Hypothyroid";
  if (condition === "hyper") return "Hyperthyroid";
  return "Condition not recorded";
}

export function observationResource(r: ResultRow) {
  const code = LOINC[r.test_code];
  return {
    resourceType: "Observation",
    id: String(r.id),
    status: r.confirmed_at ? "final" : "preliminary",
    category: [
      {
        coding: [
          {
            system: "http://terminology.hl7.org/CodeSystem/observation-category",
            code: "laboratory",
            display: "Laboratory",
          },
        ],
      },
    ],
    code: {
      coding: code ? [{ system: "http://loinc.org", code: code.code, display: code.display }] : [],
      text: code?.display ?? r.test_code,
    },
    subject: { reference: `Patient/${r.patient_id}` },
    effectiveDateTime: r.sample_date,
    issued: r.confirmed_at ?? undefined,
    valueQuantity: r.value_num != null && r.unit ? quantity(r.value_num, r.unit) : undefined,
    valueString: r.value_num == null ? (r.value_text ?? undefined) : undefined,
    referenceRange:
      r.ref_low != null || r.ref_high != null || r.ref_text
        ? [
            {
              low: r.ref_low != null && r.unit ? quantity(r.ref_low, r.unit) : undefined,
              high: r.ref_high != null && r.unit ? quantity(r.ref_high, r.unit) : undefined,
              text: r.ref_text ?? undefined,
            },
          ]
        : undefined,
  };
}

/** Wearable vital sign. LOINC 8867-4 = Heart rate; UCUM /min. */
export function sensorObservationResource(r: SensorReading) {
  return {
    resourceType: "Observation",
    id: `sensor-${r.id}`,
    status: "final",
    category: [
      {
        coding: [
          {
            system: "http://terminology.hl7.org/CodeSystem/observation-category",
            code: "vital-signs",
            display: "Vital Signs",
          },
        ],
      },
    ],
    code: {
      coding: [{ system: "http://loinc.org", code: "8867-4", display: "Heart rate" }],
      text: "Heart rate",
    },
    subject: { reference: `Patient/${r.patient_id}` },
    effectiveDateTime: r.recorded_at,
    issued: r.created_at ?? undefined,
    valueQuantity: {
      value: r.value,
      unit: "beats/minute",
      system: "http://unitsofmeasure.org",
      code: "/min",
    },
    device: r.source ? { display: r.source } : undefined,
  };
}

export function diagnosticReportResource(report: LabReportRow, results: ResultRow[]) {
  return {
    resourceType: "DiagnosticReport",
    id: String(report.id),
    status: report.extraction_status === "confirmed" ? "final" : "preliminary",
    category: [
      {
        coding: [
          {
            system: "http://terminology.hl7.org/CodeSystem/v2-0074",
            code: "LAB",
            display: "Laboratory",
          },
        ],
      },
    ],
    code: { text: "Thyroid function laboratory report" },
    subject: { reference: `Patient/${report.patient_id}` },
    effectiveDateTime: report.sample_date,
    issued: report.uploaded_at ?? undefined,
    performer: report.laboratory_name ? [{ display: report.laboratory_name }] : undefined,
    result: results.map((r) => ({ reference: `Observation/${r.id}` })),
  };
}

export function medicationRequestResource(med: MedicationRow, times: string[]) {
  return {
    resourceType: "MedicationRequest",
    id: String(med.id),
    status: "active",
    intent: "order",
    medicationCodeableConcept: { text: med.name },
    subject: { reference: `Patient/${med.patient_id}` },
    authoredOn: med.created_at ?? undefined,
    dosageInstruction: [
      {
        text: med.instructions ?? undefined,
        timing: times.length ? { code: { text: times.join(", ") } } : undefined,
        doseAndRate:
          med.dose_value != null && med.dose_unit
            ? [{ doseQuantity: quantity(med.dose_value, med.dose_unit) }]
            : undefined,
      },
    ],
  };
}

const ADMIN_STATUS: Record<string, { status: string; reason?: string }> = {
  taken: { status: "completed" },
  delayed: { status: "completed", reason: "Taken later than scheduled" },
  skipped: { status: "not-done", reason: "Patient marked this dose skipped" },
  missed: { status: "not-done", reason: "Patient marked this dose missed" },
};

export function medicationAdministrationResource(row: AdministrationRow) {
  const mapped = ADMIN_STATUS[row.response_status] ?? { status: "unknown" };
  return {
    resourceType: "MedicationAdministration",
    id: String(row.id),
    status: mapped.status,
    medicationCodeableConcept: { text: row.medication_name },
    subject: { reference: `Patient/${row.patient_id}` },
    effectiveDateTime: row.responded_at ?? row.scheduled_at,
    dosage:
      row.dose_value != null && row.dose_unit
        ? { dose: quantity(row.dose_value, row.dose_unit) }
        : undefined,
    statusReason: mapped.reason || row.reason ? [{ text: row.reason ?? mapped.reason }] : undefined,
  };
}

export type BundleEntry = { fullUrl: string; resource: { resourceType: string; id?: string } };

export function bundleResource(entries: BundleEntry[]) {
  return {
    resourceType: "Bundle",
    type: "collection",
    timestamp: new Date().toISOString(),
    total: entries.length,
    entry: entries,
  };
}
