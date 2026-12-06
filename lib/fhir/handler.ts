import { audit } from "@/lib/db";
import { sendAlert } from "@/lib/alerts";
import { log } from "@/lib/log";
import { authorizeFhir } from "./auth";
import { FHIR_HEADERS, fhirError } from "./outcome";
import { patientResource } from "./mappers";
import {
  collectionBundle,
  medicationAdministrations,
  medicationRequests,
  observations,
  patientRecord,
  reports,
  searchBundle,
  type FhirKind,
} from "./resources";
import { validateAny, validateBundleResource } from "./validate";

type BundleLike = {
  resourceType: "Bundle";
  entry?: { resource: { resourceType: string } }[];
};

function problemsIn(value: unknown): string[] {
  if ((value as BundleLike)?.resourceType === "Bundle") {
    const problems = validateBundleResource(value);
    for (const entry of (value as BundleLike).entry ?? []) problems.push(...validateAny(entry.resource));
    return problems;
  }
  return validateAny(value as { resourceType: string });
}

/** One read-only handler for every FHIR route; errors are always OperationOutcome. */
export function fhirGet(req: Request, kind: FhirKind, pathId?: string): Response {
  const access = authorizeFhir(req, kind, pathId);
  if (access instanceof Response) return access;
  const { user, patientId } = access;

  let resource: unknown;
  if (kind === "Patient") {
    const record = patientRecord(patientId);
    if (!record) return fhirError(404, "not-found", `Patient/${patientId} was not found.`, ["Patient.id"]);
    resource = patientResource(record.user, record.profile);
  } else if (kind === "Bundle") {
    resource = collectionBundle(patientId);
    if (!resource) return fhirError(404, "not-found", `Patient/${patientId} was not found.`);
  } else {
    const list =
      kind === "Observation" ? observations(patientId)
      : kind === "DiagnosticReport" ? reports(patientId)
      : kind === "MedicationRequest" ? medicationRequests(patientId)
      : medicationAdministrations(patientId);
    resource = searchBundle(kind, list);
  }

  const problems = problemsIn(resource);
  if (problems.length) {
    log.error({ fhirKind: kind, problems: problems.slice(0, 5) }, "fhir output failed validation");
    void sendAlert("fhir_validation_failed", { kind, problems: problems.slice(0, 5), patientId });
    return fhirError(500, "exception", "The server produced a resource that failed its own validation.");
  }

  audit(user.id, patientId, "fhir.read", kind, kind === "Patient" ? patientId : null, {
    endpoint: kind,
    role: user.role,
    scope: access.auditScope,
    grant: access.grantId,
  });

  return Response.json(resource, { headers: FHIR_HEADERS });
}

/** Public CapabilityStatement: advertises the read-only subset and its auth model. */
export function capabilityStatement() {
  return {
    resourceType: "CapabilityStatement",
    status: "active",
    date: new Date().toISOString(),
    kind: "instance",
    software: { name: "ThyroCare", version: "0.1.0" },
    implementation: {
      description:
        "Patient-held thyroid record. Read-only FHIR R4 subset for export and clinician review, authenticated by the same browser session as the app.",
    },
    fhirVersion: "4.0.1",
    format: ["json"],
    rest: [
      {
        mode: "server",
        documentation:
          "Patients read their own record. Clinicians need an active share grant: Observation and DiagnosticReport need the labs scope; Patient, MedicationRequest and MedicationAdministration need summary.",
        security: {
          description:
            "Session cookie tc_session, set after password and (when enforced) TOTP sign-in. No SMART on FHIR, no OAuth, no writes.",
        },
        resource: [
          { type: "Patient", interaction: [{ code: "read" }] },
          { type: "Observation", interaction: [{ code: "search-type" }] },
          { type: "DiagnosticReport", interaction: [{ code: "search-type" }] },
          { type: "MedicationRequest", interaction: [{ code: "search-type" }] },
          { type: "MedicationAdministration", interaction: [{ code: "search-type" }] },
        ],
      },
    ],
  };
}
