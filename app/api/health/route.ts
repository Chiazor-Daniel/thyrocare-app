import fs from "node:fs";
import { db, uploadsDir } from "@/lib/db";

/** Liveness plus the two runtime dependencies the container HEALTHCHECK cares about. */
export function GET() {
  let dbOk = true;
  let uploadsOk = true;
  try {
    db.prepare("SELECT 1").get();
  } catch {
    dbOk = false;
  }
  try {
    fs.accessSync(uploadsDir, fs.constants.W_OK);
  } catch {
    uploadsOk = false;
  }

  const ok = dbOk && uploadsOk;
  return Response.json(
    {
      ok,
      checks: {
        database: dbOk ? "ok" : "unavailable",
        uploads: uploadsOk ? "ok" : "unavailable",
      },
      uptimeSeconds: Math.round(process.uptime()),
    },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  );
}
