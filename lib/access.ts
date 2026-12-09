import { db } from "./db";

export type Scope = "summary" | "labs" | "original_files" | "amend";

export type Grant = {
  id: number;
  patient_id: number;
  clinician_id: number;
  scope_json: string;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
};

/** An active grant = not revoked and not expired at request time. */
export function activeGrant(clinicianId: number, patientId: number): Grant | null {
  return (
    (db
      .prepare(
        `SELECT * FROM share_grants
         WHERE clinician_id = ? AND patient_id = ? AND revoked_at IS NULL AND expires_at > ?
         ORDER BY id DESC LIMIT 1`
      )
      .get(clinicianId, patientId, new Date().toISOString()) as Grant) ?? null
  );
}

export function grantScope(g: Grant): Scope[] {
  try {
    return JSON.parse(g.scope_json).scope ?? [];
  } catch {
    return [];
  }
}

const SCOPE_LABEL: Record<Scope, string> = {
  summary: "Summary",
  labs: "Labs",
  original_files: "Original files",
  amend: "Medication changes",
};

export function scopeLabel(s: Scope): string {
  return SCOPE_LABEL[s];
}

/** Every clinician read passes this. Resource must be inside the granted scope. */
export function canReadPatient(clinicianId: number, patientId: number, resource: Scope = "summary"): boolean {
  const g = activeGrant(clinicianId, patientId);
  return !!g && grantScope(g).includes(resource);
}
