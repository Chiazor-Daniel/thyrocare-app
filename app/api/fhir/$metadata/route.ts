import { capabilityStatement } from "@/lib/fhir/handler";
import { FHIR_HEADERS } from "@/lib/fhir/outcome";

/** Public: a client needs the capability statement before it can authenticate. */
export function GET() {
  return Response.json(capabilityStatement(), {
    headers: { ...FHIR_HEADERS, "Cache-Control": "public, max-age=300" },
  });
}
