import { fhirGet } from "@/lib/fhir/handler";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return fhirGet(req, "Patient", id);
}
