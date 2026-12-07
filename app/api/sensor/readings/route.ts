import crypto from "node:crypto";
import { db, audit } from "@/lib/db";
import { env } from "@/lib/env";
import { publish } from "@/lib/events";
import { inc } from "@/lib/metrics";
import { consume } from "@/lib/rate-limit";
import { HEART_RATE, insertReading } from "@/lib/sensor";
import { parse, sensorIngestSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

/**
 * Wearable gateway ingest. Devices post one reading here; the patient page
 * receives an SSE "sensor" frame and refreshes its live chart.
 *
 * shortcut: one shared SENSOR_INGEST_KEY for the whole gateway. Upgrade to
 * per-device credentials and a device registry before real deployment.
 */
function authorized(req: Request): boolean {
  if (!env.sensorIngestKey) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${env.sensorIngestKey}`);
  return given.length === want.length && crypto.timingSafeEqual(given, want);
}

export async function POST(req: Request) {
  if (!authorized(req)) return Response.json({ error: "unauthorized" }, { status: 401 });

  const limited = consume("sensor-ingest", 120, 60_000);
  if (!limited.ok) {
    return Response.json(
      { error: "rate_limited", retryAfterSeconds: limited.retryAfterSeconds },
      { status: 429, headers: { "retry-after": String(limited.retryAfterSeconds) } }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }

  const input = parse(sensorIngestSchema, body);
  if (!input) return Response.json({ error: "invalid_reading" }, { status: 400 });

  const patient = db
    .prepare("SELECT id FROM users WHERE id = ? AND role = 'patient'")
    .get(input.patientId);
  if (!patient) return Response.json({ error: "unknown_patient" }, { status: 404 });

  const reading = insertReading(input.patientId, {
    metric: HEART_RATE,
    value: input.value,
    unit: input.unit,
    recordedAt: input.recordedAt,
    source: input.source ?? "sensor gateway",
  });

  audit(null, input.patientId, "sensor.ingest", "sensor_reading", reading.id, {
    metric: reading.metric,
    source: reading.source,
  });
  inc("tc_sensor_readings_total", "Sensor readings accepted by the ingest endpoint");
  publish(input.patientId, "sensor");

  return Response.json(
    {
      id: reading.id,
      patientId: reading.patient_id,
      metric: reading.metric,
      value: reading.value,
      unit: reading.unit,
      recordedAt: reading.recorded_at,
    },
    { status: 201, headers: { "cache-control": "no-store" } }
  );
}
