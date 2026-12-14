import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/sensor/readings/route";
import { db } from "@/lib/db";
import { subscribe } from "@/lib/events";
import { sensorObservationResource } from "@/lib/fhir/mappers";
import { collectionBundle } from "@/lib/fhir/resources";
import { validateBundleResource, validateResource } from "@/lib/fhir/validate";
import { HEART_RATE, insertReading, recentReadings } from "@/lib/sensor";
import { parse, sensorIngestSchema } from "@/lib/validation";

const KEY = "test-sensor-ingest-key";

const post = (body: unknown, key?: string) =>
  POST(
    new Request("http://localhost/api/sensor/readings", {
      method: "POST",
      headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify(body),
    })
  );

const reading = (over: Record<string, unknown> = {}) => ({
  patientId: 1,
  value: 72,
  unit: "bpm",
  recordedAt: new Date().toISOString(),
  source: "test band",
  ...over,
});

describe("sensor ingest validation", () => {
  it("accepts a plausible reading and rejects impossible ones", () => {
    expect(parse(sensorIngestSchema, reading())).not.toBeNull();
    expect(parse(sensorIngestSchema, reading({ value: 300 }))).toBeNull();
    expect(parse(sensorIngestSchema, reading({ value: 5 }))).toBeNull();
    expect(parse(sensorIngestSchema, reading({ unit: "furlongs" }))).toBeNull();
    expect(parse(sensorIngestSchema, reading({ recordedAt: "yesterday" }))).toBeNull();
    expect(parse(sensorIngestSchema, reading({ patientId: 0 }))).toBeNull();
  });
});

describe("sensor ingest route", () => {
  it("refuses a missing or wrong key", async () => {
    expect((await post(reading())).status).toBe(401);
    expect((await post(reading(), "nope")).status).toBe(401);
  });

  it("stores the reading, audits it and announces it without PHI", async () => {
    const events: { type: string; at: string; id?: number }[] = [];
    const unsubscribe = subscribe(1, (e) => events.push(e));
    const res = await post(reading({ value: 77 }), KEY);
    unsubscribe();

    expect(res.status).toBe(201);
    const body = (await res.json()) as { id: number; value: number };
    expect(body.value).toBe(77);

    const row = recentReadings(1)[0];
    expect(row.id).toBe(body.id);
    expect(row.metric).toBe(HEART_RATE);
    // Server components can only hand plain objects to client components.
    expect(Object.getPrototypeOf(row)).toBe(Object.prototype);

    const audit = db
      .prepare("SELECT action FROM audit_events WHERE resource_type = 'sensor_reading' AND resource_id = ?")
      .get(body.id) as { action: string } | undefined;
    expect(audit?.action).toBe("sensor.ingest");

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "sensor" });
    expect(events[0].id).toEqual(expect.any(Number));
  });

  it("rejects an unknown patient and a malformed body", async () => {
    expect((await post(reading({ patientId: 999 }), KEY)).status).toBe(404);
    expect((await post(reading({ value: "fast" }), KEY)).status).toBe(400);
    const bad = new Request("http://localhost/api/sensor/readings", {
      method: "POST",
      headers: { authorization: `Bearer ${KEY}` },
      body: "{not json",
    });
    expect((await POST(bad)).status).toBe(400);
  });
});

describe("sensor readings as FHIR", () => {
  it("maps to a valid vital-signs Observation and joins the collection bundle", () => {
    const row = insertReading(1, {
      metric: HEART_RATE,
      value: 68,
      unit: "bpm",
      recordedAt: new Date().toISOString(),
      source: "test band",
    });
    const resource = sensorObservationResource(row);

    expect(resource).toMatchObject({
      resourceType: "Observation",
      id: `sensor-${row.id}`,
      status: "final",
      code: { coding: [{ system: "http://loinc.org", code: "8867-4" }] },
      valueQuantity: { value: 68, unit: "beats/minute", code: "/min" },
    });
    expect(validateResource("Observation", resource)).toEqual([]);

    const bundle = collectionBundle(1)!;
    expect(bundle.entry.some((e) => e.resource.id === `sensor-${row.id}`)).toBe(true);
    expect(validateBundleResource(bundle)).toEqual([]);
  });
});
