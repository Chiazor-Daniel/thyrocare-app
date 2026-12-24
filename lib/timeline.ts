import { db } from "./db";
import { displayStatus } from "./rules";
import { labTrends, patientTimezone } from "./queries";
import { SYMPTOMS, symptomLabel } from "./symptoms";
import type { TimelineData } from "./timeline-view";

const at = (iso: string) => Date.parse(iso.length === 10 ? `${iso}T10:00:00Z` : iso);
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** One name per symptom: the catalogue's current wording, so an older label does not start a second row. */
const nameOf = (code: string | null, label: string) => (SYMPTOMS.some((x) => x.code === code) ? symptomLabel(code!) : sentence(label));

/** Everything a patient recorded, on one clock. Labs are left out when a grant does not cover them. */
export function healthTimeline(patientId: number, { labs = true }: { labs?: boolean } = {}): TimelineData {
  const now = new Date();
  const entries = db
    .prepare("SELECT id, captured_at, note, red_flag_level FROM symptom_entries WHERE patient_id = ? ORDER BY captured_at")
    .all(patientId) as { id: number; captured_at: string; note: string | null; red_flag_level: string | null }[];
  const items = db
    .prepare("SELECT i.entry_id, i.symptom_code, i.label, i.severity FROM symptom_items i JOIN symptom_entries e ON e.id = i.entry_id WHERE e.patient_id = ?")
    .all(patientId) as { entry_id: number; symptom_code: string | null; label: string | null; severity: string | null }[];
  const doses = db
    .prepare("SELECT scheduled_at, response_status FROM dose_events WHERE patient_id = ? ORDER BY scheduled_at")
    .all(patientId) as { scheduled_at: string; response_status: string }[];
  const schedules = db
    .prepare(
      `SELECT s.start_date, s.version, m.name, m.dose_value, m.dose_unit FROM medication_schedules s
       JOIN medications m ON m.id = s.medication_id WHERE m.patient_id = ? AND s.start_date IS NOT NULL ORDER BY s.start_date`
    )
    .all(patientId) as { start_date: string; version: number; name: string; dose_value: number; dose_unit: string }[];

  return {
    tz: patientTimezone(patientId),
    now: now.getTime(),
    labs: labs
      ? labTrends(patientId).map((t) => ({
          code: t.code,
          unit: t.unit,
          refLow: t.refLow,
          refHigh: t.refHigh,
          points: t.points.map((p) => ({ t: at(p.date), value: p.value, text: p.valueText })),
        }))
      : [],
    doses: doses.map((d) => ({ t: at(d.scheduled_at), status: displayStatus(d.response_status, d.scheduled_at, now) })),
    checkins: entries.map((e) => ({
      t: at(e.captured_at),
      note: e.note,
      flagged: Boolean(e.red_flag_level && e.red_flag_level !== "none"),
      items: items.filter((i) => i.entry_id === e.id && i.label).map((i) => ({ label: nameOf(i.symptom_code, i.label!), severity: i.severity })),
    })),
    changes: schedules.map((s, i) => ({
      t: at(s.start_date),
      label: `${i === 0 ? "Schedule started" : "Schedule changed"}: ${s.name} ${s.dose_value} ${s.dose_unit}`,
    })),
  };
}
