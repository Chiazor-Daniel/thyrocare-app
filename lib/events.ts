import { db } from "./db";

/** In-process live-update bus. Frames carry a type and timestamp — never PHI. */

export type LiveEventType = "checkin" | "dose" | "lab" | "access" | "sensor";
export type LiveEvent = { type: LiveEventType; at: string };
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

/** Patient self, plus any clinician holding an unexpired, unrevoked grant. */
export function audienceFor(patientId: number): number[] {
  const rows = db
    .prepare("SELECT clinician_id FROM share_grants WHERE patient_id = ? AND revoked_at IS NULL AND expires_at > ?")
    .all(patientId, new Date().toISOString()) as { clinician_id: number }[];
  return [patientId, ...rows.map((r) => r.clinician_id)];
}

/** `extra` carries listeners who lost access in this very change (revokes). */
export function publish(patientId: number, type: LiveEventType, extra: number[] = []) {
  const event: LiveEvent = { type, at: new Date().toISOString() };
  for (const id of new Set([...audienceFor(patientId), ...extra])) {
    for (const fn of listeners.get(id) ?? []) {
      try {
        fn(event);
      } catch {
        // A broken stream must not fail the write that triggered it.
      }
    }
  }
}

/** Test seam. */
export function listenerCount(): number {
  let n = 0;
  for (const set of listeners.values()) n += set.size;
  return n;
}
