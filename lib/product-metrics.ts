import { db } from "./db";

/**
 * §12 product metrics. Aggregates only: no patient identifiers leave the DB.
 * They describe how the product is used, not clinical outcomes.
 */
export type ProductMetrics = {
  activePatients: number;
  checkinCompletionRate: number | null;
  symptomEntries: number;
  symptomEntriesPerPatient: number | null;
  medicationResponseRate: number | null;
  unansweredReminderRate: number | null;
  labRecordCompleteness: number | null;
  sharedSummaries: number;
};

export function productMetrics(now = new Date()): ProductMetrics {
  const from = new Date(now.getTime() - 28 * 864e5).toISOString();
  const activePatients = (db.prepare("SELECT count(*) c FROM patient_profiles").get() as { c: number }).c;

  // Patient-days with at least one check-in against active patients × 28 days.
  // Opt-outs are not modelled yet, so this is a floor, not an attrition measure.
  const checkinDays = (
    db
      .prepare(
        `SELECT count(*) c FROM (
           SELECT patient_id, substr(captured_at, 1, 10) d FROM symptom_entries WHERE captured_at >= ? GROUP BY patient_id, d
         )`
      )
      .get(from) as { c: number }
  ).c;
  const symptomEntries = (db.prepare("SELECT count(*) c FROM symptom_entries WHERE captured_at >= ?").get(from) as { c: number }).c;

  const doses = db
    .prepare(
      `SELECT count(*) total, coalesce(sum(response_status = 'unanswered'), 0) unanswered
       FROM dose_events WHERE scheduled_at >= ?`
    )
    .get(from) as { total: number; unanswered: number };
  const answered = doses.total - doses.unanswered;

  const labs = db
    .prepare(
      `SELECT count(*) reports,
              coalesce(sum(CASE WHEN sample_date IS NOT NULL AND EXISTS (
                SELECT 1 FROM lab_results l WHERE l.report_id = r.id AND l.is_current = 1
              ) AND NOT EXISTS (
                SELECT 1 FROM lab_results l WHERE l.report_id = r.id AND l.is_current = 1
                  AND (l.test_code IS NULL OR l.test_code = '' OR l.value_text IS NULL OR l.value_text = ''
                    OR l.unit IS NULL OR l.unit = '' OR l.confirmed_at IS NULL)
              ) THEN 1 ELSE 0 END), 0) complete
       FROM lab_reports r`
    )
    .get() as { reports: number; complete: number };

  return {
    activePatients,
    checkinCompletionRate: activePatients ? Math.min(1, checkinDays / (activePatients * 28)) : null,
    symptomEntries,
    symptomEntriesPerPatient: activePatients ? symptomEntries / activePatients : null,
    medicationResponseRate: doses.total ? answered / doses.total : null,
    unansweredReminderRate: doses.total ? doses.unanswered / doses.total : null,
    labRecordCompleteness: labs.reports ? labs.complete / labs.reports : null,
    sharedSummaries: (db.prepare("SELECT count(*) c FROM share_grants").get() as { c: number }).c,
  };
}

const GAUGES: [keyof ProductMetrics, string, string][] = [
  ["activePatients", "thyrocare_product_active_patients", "Patients with a profile"],
  ["checkinCompletionRate", "thyrocare_product_checkin_completion_ratio", "Patient-days with a check-in over active patients × 28 days"],
  ["symptomEntries", "thyrocare_product_symptom_entries_28d", "Symptom entries in the last 28 days"],
  ["symptomEntriesPerPatient", "thyrocare_product_symptom_entries_per_patient", "Symptom entries in the last 28 days per active patient"],
  ["medicationResponseRate", "thyrocare_product_medication_response_ratio", "Dose reminders with an explicit response, last 28 days"],
  ["unansweredReminderRate", "thyrocare_product_unanswered_reminder_ratio", "Dose reminders with no response, last 28 days"],
  ["labRecordCompleteness", "thyrocare_product_lab_record_completeness_ratio", "Lab reports with confirmed test, value, unit and sample date"],
  ["sharedSummaries", "thyrocare_product_shared_summaries", "Patient-authorized summaries shared with clinicians"],
];

export function renderProductMetrics(now = new Date()): string {
  const m = productMetrics(now);
  const lines: string[] = [];
  for (const [field, name, help] of GAUGES) {
    lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} gauge`);
    const value = m[field];
    lines.push(`${name} ${typeof value === "number" ? Number(value.toFixed(4)) : "NaN"}`);
  }
  return lines.join("\n") + "\n";
}
