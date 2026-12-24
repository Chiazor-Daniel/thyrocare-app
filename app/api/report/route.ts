import { userFromRequest } from "@/lib/session";
import { audit } from "@/lib/db";
import { buildReportPdf, REPORT_DAYS, REPORT_TYPES } from "@/lib/report";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const u = userFromRequest(req);
  if (!u || u.role !== "patient") return new Response("Sign in required", { status: 401 });
  const asked = Number(new URL(req.url).searchParams.get("days"));
  const days = (REPORT_DAYS as readonly number[]).includes(asked) ? asked : 90;
  // What the patient left out of the summary must stay out of the file.
  const chosen = REPORT_TYPES.filter((t) => new URL(req.url).searchParams.getAll("types").includes(t));
  const types = chosen.length ? chosen : REPORT_TYPES;
  const pdf = await buildReportPdf(u, days, types);
  audit(u.id, u.id, "report.exported", "patient", u.id, { days, types, format: "pdf" });
  return new Response(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="thyrocare-summary-${new Date().toISOString().slice(0, 10)}.pdf"`,
      "cache-control": "no-store",
    },
  });
}
