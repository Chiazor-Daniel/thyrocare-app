import { db } from "./db";
import { withBusyRetry } from "./resilience";

/** The one wearable metric ThyroCare ingests today: resting heart rate. */
export const HEART_RATE = "heart_rate";

export type SensorReading = {
  id: number;
  patient_id: number;
  metric: string;
  value: number;
  unit: string;
  recorded_at: string;
  source: string | null;
  created_at: string | null;
};

export type NewReading = {
  metric: string;
  value: number;
  unit: string;
  recordedAt: string;
  source?: string | null;
};

export function insertReading(patientId: number, input: NewReading): SensorReading {
  const now = new Date().toISOString();
  const result = withBusyRetry(() =>
    db
      .prepare(
        `INSERT INTO sensor_readings (patient_id,metric,value,unit,recorded_at,source,created_at)
         VALUES (?,?,?,?,?,?,?)`
      )
      .run(patientId, input.metric, input.value, input.unit, input.recordedAt, input.source ?? null, now)
  );
  // node:sqlite rows have a null prototype, which server components cannot hand to a client.
  return {
    ...(db.prepare("SELECT * FROM sensor_readings WHERE id = ?").get(Number(result.lastInsertRowid)) as SensorReading),
  };
}

/** Newest first, bounded so a chatty device cannot grow a page without limit. */
export function recentReadings(patientId: number, metric = HEART_RATE, limit = 60): SensorReading[] {
  const rows = db
    .prepare(
      `SELECT * FROM sensor_readings WHERE patient_id = ? AND metric = ?
       ORDER BY recorded_at DESC, id DESC LIMIT ?`
    )
    .all(patientId, metric, limit) as SensorReading[];
  return rows.map((row) => ({ ...row }));
}
