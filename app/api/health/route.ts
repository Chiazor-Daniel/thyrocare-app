import { db } from "@/lib/db";

/** Liveness plus database reachability, used by the container HEALTHCHECK. */
export function GET() {
  try {
    db.prepare("SELECT 1").get();
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ ok: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
