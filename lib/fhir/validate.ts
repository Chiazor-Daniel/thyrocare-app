import { z } from "zod";

/**
 * Structural FHIR R4 checks. This is not an HL7 validator: it guarantees the
 * shapes ThyroCare emits, not full conformance to every cardinality or slicing
 * rule in the specification.
 */

const dateTime = z.string().min(1);
const reference = z.object({ reference: z.string().min(1), display: z.string().optional() });
const coding = z.object({ system: z.string().optional(), code: z.string().optional(), display: z.string().optional() });
const codeableConcept = z.object({ coding: z.array(coding).optional(), text: z.string().min(1).optional() });
const quantity = z.object({
  value: z.number(),
  unit: z.string().optional(),
  system: z.string().optional(),
  code: z.string().optional(),
});

const patient = z.object({
  resourceType: z.literal("Patient"),
  id: z.string().min(1),
  identifier: z.array(z.object({ system: z.string(), value: z.string() })).optional(),
  active: z.boolean().optional(),
  name: z.array(z.object({ use: z.string().optional(), family: z.string().optional(), given: z.array(z.string()).optional() })).min(1),
  telecom: z.array(z.object({ system: z.string().optional(), value: z.string().optional() })).optional(),
  extension: z.array(z.looseObject({ url: z.string().min(1) })).optional(),
});

const observation = z.object({
  resourceType: z.literal("Observation"),
  id: z.string().min(1),
  status: z.enum(["final", "preliminary"]),
  code: codeableConcept.refine((c) => !!c.text || (c.coding?.length ?? 0) > 0, "Observation needs a code"),
  subject: reference,
  effectiveDateTime: dateTime,
  issued: dateTime.optional(),
  valueQuantity: quantity.optional(),
  valueString: z.string().optional(),
  referenceRange: z
    .array(z.object({ low: quantity.optional(), high: quantity.optional(), text: z.string().optional() }))
    .optional(),
});

const diagnosticReport = z.object({
  resourceType: z.literal("DiagnosticReport"),
  id: z.string().min(1),
  status: z.enum(["final", "preliminary"]),
  code: codeableConcept,
  subject: reference,
  effectiveDateTime: dateTime,
  issued: dateTime.optional(),
  performer: z.array(z.object({ display: z.string().optional() })).optional(),
  result: z.array(reference).optional(),
});

const medicationRequest = z.object({
  resourceType: z.literal("MedicationRequest"),
  id: z.string().min(1),
  status: z.literal("active"),
  intent: z.literal("order"),
  medicationCodeableConcept: codeableConcept,
  subject: reference,
  authoredOn: dateTime.optional(),
  dosageInstruction: z.array(z.looseObject({ text: z.string().optional() })).optional(),
});

const medicationAdministration = z.object({
  resourceType: z.literal("MedicationAdministration"),
  id: z.string().min(1),
  status: z.enum(["completed", "not-done", "unknown"]),
  medicationCodeableConcept: codeableConcept,
  subject: reference,
  effectiveDateTime: dateTime,
  dosage: z.object({ dose: quantity.optional() }).optional(),
  statusReason: z.array(codeableConcept).optional(),
});

const schemas = {
  Patient: patient,
  Observation: observation,
  DiagnosticReport: diagnosticReport,
  MedicationRequest: medicationRequest,
  MedicationAdministration: medicationAdministration,
} as const;

export type KnownKind = keyof typeof schemas;

export const bundle = z.object({
  resourceType: z.literal("Bundle"),
  type: z.enum(["collection", "searchset"]),
  timestamp: z.string().min(1),
  total: z.number().int().nonnegative(),
  entry: z.array(
    z.looseObject({
      fullUrl: z.string().optional(),
      resource: z.looseObject({ resourceType: z.string().min(1), id: z.string().optional() }),
    })
  ),
});

/** Structural issues in one resource; an empty list means valid enough to serve. */
export function validateResource(kind: KnownKind, resource: unknown): string[] {
  const parsed = schemas[kind].safeParse(resource);
  if (parsed.success) return [];
  return parsed.error.issues.map((i) => `${kind}${i.path.length ? `.${i.path.join(".")}` : ""}: ${i.message}`);
}

/** Same check by runtime type; unknown resource types pass, since none are emitted today. */
export function validateAny(resource: { resourceType: string }): string[] {
  return resource.resourceType in schemas
    ? validateResource(resource.resourceType as KnownKind, resource)
    : [];
}

type Entry = { fullUrl?: string; resource: { resourceType: string; id?: string; [key: string]: unknown } };

/** Schema plus internal consistency: every reference resolves inside the bundle. */
export function validateBundleResource(value: unknown): string[] {
  const parsed = bundle.safeParse(value);
  if (!parsed.success) return parsed.error.issues.map((i) => `Bundle.${i.path.join(".")}: ${i.message}`);
  const entries = parsed.data.entry as Entry[];

  const known = new Set<string>();
  for (const entry of entries) {
    const { resourceType, id } = entry.resource;
    if (id) known.add(`${resourceType}/${id}`);
  }

  const problems: string[] = [];
  // Only a collection bundle claims to be self-contained; a searchset may reference outside itself.
  const selfContained = parsed.data.type === "collection";
  const check = (ref: unknown, where: string) => {
    if (selfContained && typeof ref === "string" && !known.has(ref)) {
      problems.push(`${where}: unresolved reference ${ref}`);
    }
  };

  for (const [index, entry] of entries.entries()) {
    const r = entry.resource;
    const subject = (r.subject as { reference?: string } | undefined)?.reference;
    check(subject, `entry[${index}].subject`);
    if (Array.isArray(r.result)) {
      for (const [j, ref] of (r.result as { reference?: string }[]).entries()) {
        check(ref.reference, `entry[${index}].result[${j}]`);
      }
    }
    if (r.resourceType !== "Patient" && r.resourceType !== "Bundle" && !subject) {
      problems.push(`entry[${index}]: ${r.resourceType} has no subject reference`);
    }
    if (entry.fullUrl && r.id && !entry.fullUrl.endsWith(`${r.resourceType}/${r.id}`)) {
      problems.push(`entry[${index}].fullUrl does not match ${r.resourceType}/${r.id}`);
    }
  }
  return problems;
}
