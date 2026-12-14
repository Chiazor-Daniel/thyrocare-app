import { db } from "./db";

/**
 * Durable live-update bus. A frame is written to `live_events` first, then
 * delivered to any in-process listeners for low latency. The SSE route also
 * polls the table with a cursor, so a second process or a restart still
 * converges. Frames carry a type and timestamp, never PHI.
 */

export type LiveEventType = "checkin" | "dose" | "lab" | "access" | "sensor" | "message" | "appointment";
export type LiveEvent = { type: LiveEventType; at: string; id?: number };
type Listener = (event: LiveEvent) => void;

const key = "__tcEvents" as const;
const store = globalThis as unknown as { [key]?: Map<number, Set<Listener>> };
const listeners: Map<number, Set<Listener>> = (store[key] ??= new Map());

export function subscribe(userId: number, fn: Listener): () => void {
  let set = listeners.get(userId);
  if (!set) listeners.set(userId, (set = new Set()));
  set.add(fn);
  return () => {
    set.delete(fn);
    if (set.size === 0) listeners.delete(userId);
  };
}

/** Patient self, plus any clinician holding an unexpired, unrevoked, verified grant. */
export function audienceFor(patientId: number): number[] {
  const rows = db
    .prepare(
      `SELECT g.clinician_id FROM share_grants g
       JOIN clinician_profiles cp ON cp.user_id = g.clinician_id
       WHERE g.patient_id = ? AND g.revoked_at IS NULL AND g.expires_at > ?
         AND cp.verification_status = 'verified'`
    )
    .all(patientId, new Date().toISOString()) as { clinician_id: number }[];
  return [patientId, ...rows.map((r) => r.clinician_id)];
}

export function publish(patientId: number, type: LiveEventType, extra: number[] = []): LiveEvent {
  const at = new Date().toISOString();
  let id: number | undefined;
  try {
    const r = db
      .prepare("INSERT INTO live_events (patient_id, type, at, created_at) VALUES (?,?,?,?)")
      .run(patientId, type, at, at);
    id = Number(r.lastInsertRowid);
    if (id % 200 === 0) db.prepare("DELETE FROM live_events WHERE created_at < ?").run(new Date(Date.now() - 3600_000).toISOString());
  } catch {
    // The bus is best-effort; a failed write must not fail the action.
  }
  const event: LiveEvent = { type, at, id };
  for (const listenerId of new Set([...audienceFor(patientId), ...extra])) {
    for (const fn of listeners.get(listenerId) ?? []) {
      try {
        fn(event);
      } catch {
        // A broken stream must not fail the write that triggered it.
      }
    }
  }
  return event;
}

/**
 * Events visible to a user after a cursor. Used by the SSE route so a second
 * process (or a reconnect) sees the same frames as the in-process listeners.
 */
export function eventsSince(userId: number, afterId: number, limit = 50): { events: LiveEvent[]; lastId: number } {
  const now = new Date().toISOString();
  const rows = db
    .prepare(
      `SELECT e.id, e.type, e.at FROM live_events e
       WHERE e.id > ? AND (
         e.patient_id = ? OR EXISTS (
           SELECT 1 FROM share_grants g
           JOIN clinician_profiles cp ON cp.user_id = g.clinician_id
           WHERE g.patient_id = e.patient_id AND g.clinician_id = ?
             AND g.revoked_at IS NULL AND g.expires_at > ?
             AND cp.verification_status = 'verified'
         )
       )
       ORDER BY e.id LIMIT ?`
    )
    .all(afterId, userId, userId, now, limit) as { id: number; type: LiveEventType; at: string }[];
  return {
    events: rows.map((r) => ({ id: r.id, type: r.type, at: r.at })),
    lastId: rows.length ? rows[rows.length - 1].id : afterId,
  };
}

export function latestEventId(): number {
  return (db.prepare("SELECT COALESCE(MAX(id), 0) AS id FROM live_events").get() as { id: number }).id;
}

/** Test seam. */
export function listenerCount(): number {
  let n = 0;
  for (const set of listeners.values()) n += set.size;
  return n;
}
