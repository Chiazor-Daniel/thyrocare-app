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
        `SELECT g.* FROM share_grants g
         JOIN clinician_profiles cp ON cp.user_id = g.clinician_id
         WHERE g.clinician_id = ? AND g.patient_id = ?
           AND g.revoked_at IS NULL AND g.expires_at > ?
           AND cp.verification_status = 'verified'
           AND COALESCE(cp.account_status, 'active') <> 'suspended'
         ORDER BY g.id DESC LIMIT 1`
      )
      .get(clinicianId, patientId, new Date().toISOString()) as Grant) ?? null
  );
}

export type GrantableClinician = {
  id: number;
  display_name: string;
  clinic: string | null;
  title: string | null;
  license_id: string | null;
};

/**
 * A clinician a patient may grant access to: an active, verified account that
 * belongs to a real clinic. Suspended and unverified accounts never appear.
 */
export function grantableClinicians(): GrantableClinician[] {
  return db
    .prepare(
      `SELECT u.id, u.display_name, c.name AS clinic, cp.title, cp.license_id
       FROM users u
       JOIN clinician_profiles cp ON cp.user_id = u.id
       JOIN clinics c ON c.id = cp.clinic_id
       WHERE u.role = 'clinician'
         AND COALESCE(cp.account_status, 'active') = 'active'
         AND cp.verification_status = 'verified'
       ORDER BY u.display_name`
    )
    .all() as GrantableClinician[];
}

export function isGrantableClinician(userId: number): boolean {
  const row = db
    .prepare(
      `SELECT 1 FROM users u JOIN clinician_profiles cp ON cp.user_id = u.id
       WHERE u.id = ? AND u.role = 'clinician' AND cp.clinic_id IS NOT NULL
         AND COALESCE(cp.account_status, 'active') = 'active'
         AND cp.verification_status = 'verified'`
    )
    .get(userId);
  return Boolean(row);
}

/** Scope arrays come from JSON columns; keep only known values, summary first. */
export function sanitizeScope(input: unknown): Scope[] {
  const known: Scope[] = ["summary", "labs", "original_files", "amend"];
  const raw = Array.isArray(input) ? input : [];
  const picked = known.filter((s) => raw.includes(s));
  return ["summary", ...picked.filter((s) => s !== "summary")];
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
