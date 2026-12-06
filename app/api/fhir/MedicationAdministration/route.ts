import { fhirGet } from "@/lib/fhir/handler";

export function GET(req: Request) {
  return fhirGet(req, "MedicationAdministration");
}
