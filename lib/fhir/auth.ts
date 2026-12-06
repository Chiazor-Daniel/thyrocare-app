import { activeGrant, grantScope, type Scope } from "@/lib/access";
import { userFromRequest, type User } from "@/lib/session";
import type { FhirKind } from "./resources";
import { fhirError } from "./outcome";

/** Which grant scope a resource needs. Summary covers identity and medicines. */
const REQUIRED_SCOPE: Record<FhirKind, Scope> = {
  Patient: "summary",
  Observation: "labs",
  DiagnosticReport: "labs",
  Bundle: "labs",
  MedicationRequest: "summary",
  MedicationAdministration: "summary",
};

export type FhirAccess = {
  user: User;
  patientId: number;
  /** Recorded in the audit row: "self" or the grant scope that allowed the read. */
  auditScope: string;
  grantId: number | null;
};

/** Accepts `1` and `Patient/1`; anything else is null. */
export function parsePatientId(raw: string | null): number | null {
  if (!raw) return null;
  const match = /^(?:Patient\/)?(\d{1,12})$/.exec(raw.trim());
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** Patient self, or a clinician holding the scope this resource needs. */
export function authorizeFhir(req: Request, kind: FhirKind, pathId?: string): FhirAccess | Response {
  const user = userFromRequest(req);
  if (!user) return fhirError(401, "login", "Sign in to read FHIR resources.");

  const raw = pathId ?? new URL(req.url).searchParams.get("patient");
  const patientId = parsePatientId(raw);
  if (!patientId) {
    return fhirError(
      400,
      "invalid",
      "Provide the patient as ?patient=<id> or /Patient/<id>.",
      kind === "Patient" ? ["Patient.id"] : ["Bundle.entry"]
    );
  }

  if (user.role === "patient") {
    if (user.id !== patientId) return fhirError(403, "forbidden", "A patient may read only their own record.");
    return { user, patientId, auditScope: "self", grantId: null };
  }
  if (user.role !== "clinician") {
    return fhirError(403, "forbidden", "Administrator accounts have no access to patient records.");
  }

  const scope = REQUIRED_SCOPE[kind];
  const grant = activeGrant(user.id, patientId);
  if (!grant || !grantScope(grant).includes(scope)) {
    return fhirError(403, "forbidden", `A clinician needs an active grant with the "${scope}" scope for this patient.`);
  }
  return { user, patientId, auditScope: scope, grantId: grant.id };
}
