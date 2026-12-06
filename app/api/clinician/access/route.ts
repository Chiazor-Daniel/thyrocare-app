import { getUser } from "@/lib/session";
import { canReadPatient } from "@/lib/access";

export async function GET(req: Request) {
  const u = await getUser();
  if (!u) return Response.json({ allowed: false, reason: "signed_out" }, { status: 401 });
  if (u.role !== "clinician") return Response.json({ allowed: false, reason: "not_clinician" }, { status: 403 });
  const patientId = Number(new URL(req.url).searchParams.get("patientId"));
  if (!Number.isInteger(patientId)) return Response.json({ allowed: false, reason: "bad_patient" }, { status: 400 });
  const allowed = canReadPatient(u.id, patientId, "summary");
  return Response.json({ allowed }, { headers: { "Cache-Control": "no-store" } });
}
