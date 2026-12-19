import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { currentResults } from "@/lib/queries";
import { signSession } from "@/lib/session";
import { observationResource } from "@/lib/fhir/mappers";
import { collectionBundle } from "@/lib/fhir/resources";
import { validateBundleResource, validateResource } from "@/lib/fhir/validate";
import { capabilityStatement, fhirGet } from "@/lib/fhir/handler";
import golden from "../fixtures/fhir/observation-tsh.json";

const get = (path: string, userId?: number) =>
  new Request(`http://localhost${path}`, {
    headers: userId ? { cookie: `tc_session=${signSession(userId, 0)}` } : {},
  });

const json = async (res: Response) => (await res.json()) as Record<string, unknown>;

describe("FHIR mapping", () => {
  it("matches the golden Observation for the seeded 28 Nov TSH result", () => {
    const row = currentResults(1).find((r) => r.report_id === 2 && r.test_code === "TSH");
    expect(row).toBeDefined();
    expect(observationResource(row!)).toEqual(golden);
  });

  it("keeps text-only, unconfirmed values out of valueQuantity", () => {
    const resource = observationResource({
      ...currentResults(1)[0],
      id: 99,
      test_code: "UNKNOWN",
      value_num: null,
      value_text: "positive",
      confirmed_at: null,
      unit: null,
    });
    expect(resource.code.coding).toEqual([]);
    expect(resource.code.text).toBe("UNKNOWN");
    expect(resource.valueQuantity).toBeUndefined();
    expect(resource.valueString).toBe("positive");
    expect(resource.status).toBe("preliminary");
  });
});

describe("FHIR validation", () => {
  it("accepts the collection bundle built from the seeded patient", () => {
    const bundle = collectionBundle(1);
    expect(bundle).not.toBeNull();
    expect(validateBundleResource(bundle)).toEqual([]);
    expect(validateResource("Patient", bundle!.entry[0].resource)).toEqual([]);
  });

  it("rejects a bundle whose DiagnosticReport points outside it", () => {
    const bundle = collectionBundle(1)!;
    const index = bundle.entry.findIndex((e) => e.resource.resourceType === "DiagnosticReport");
    (bundle.entry[index].resource as { result?: unknown }).result = [{ reference: "Observation/9999" }];
    expect(validateBundleResource(bundle)).toContain(`entry[${index}].result[0]: unresolved reference Observation/9999`);
  });
});

describe("FHIR authorization and audit", () => {
  it("serves the patient their own record with no-store headers", async () => {
    const res = fhirGet(get("/api/fhir/Patient/1", 1), "Patient", "1");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/fhir+json");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const body = await json(res);
    expect(body).toMatchObject({ resourceType: "Patient", id: "1" });
  });

  it("rejects a missing session and a different patient", async () => {
    expect(fhirGet(get("/api/fhir/Bundle?patient=1"), "Bundle").status).toBe(401);
    expect(fhirGet(get("/api/fhir/Patient/1", 2), "Patient", "1").status).toBe(403);
  });

  it("lets a clinician read granted labs but not another patient", async () => {
    const granted = fhirGet(get("/api/fhir/Observation?patient=2", 3), "Observation");
    expect(granted.status).toBe(200);
    const bundle = await json(granted);
    expect(bundle.type).toBe("searchset");
    // The seeded grant covers patient 2's record: access is allowed and every entry is theirs
    // (four lab panels of three tests, plus two weeks of heart-rate readings).
    const entries = bundle.entry as { resource: { subject?: { reference?: string } } }[];
    expect(bundle.total).toBe(12 + 14);
    expect(entries.every((e) => e.resource.subject?.reference === "Patient/2")).toBe(true);

    expect(fhirGet(get("/api/fhir/Observation?patient=1", 3), "Observation").status).toBe(403);
    expect(fhirGet(get("/api/fhir/MedicationRequest?patient=2", 3), "MedicationRequest").status).toBe(200);
  });

  it("denies administrator roles even when they ask for a patient", () => {
    expect(fhirGet(get("/api/fhir/Patient/1", 4), "Patient", "1").status).toBe(403);
    expect(fhirGet(get("/api/fhir/Bundle?patient=2", 4), "Bundle").status).toBe(403);
    expect(fhirGet(get("/api/fhir/Observation?patient=2", 5), "Observation").status).toBe(403);
  });

  it("rejects a malformed patient identifier with an OperationOutcome", async () => {
    const res = fhirGet(get("/api/fhir/Observation?patient=amara", 1), "Observation");
    expect(res.status).toBe(400);
    expect(await json(res)).toMatchObject({ resourceType: "OperationOutcome" });
  });

  it("writes an audit row for every successful read", async () => {
    fhirGet(get("/api/fhir/Bundle?patient=1", 1), "Bundle");
    const row = db
      .prepare("SELECT action, resource_type, meta_json FROM audit_events ORDER BY id DESC LIMIT 1")
      .get() as { action: string; resource_type: string; meta_json: string };
    expect(row.action).toBe("fhir.read");
    expect(row.resource_type).toBe("Bundle");
    expect(JSON.parse(row.meta_json)).toMatchObject({ endpoint: "Bundle", role: "patient", scope: "self" });
  });

  it("publishes a capability statement without patient data", () => {
    const statement = capabilityStatement();
    expect(statement).toMatchObject({ resourceType: "CapabilityStatement", fhirVersion: "4.0.1", status: "active" });
    expect(JSON.stringify(statement)).not.toContain("Amara");
  });
});
