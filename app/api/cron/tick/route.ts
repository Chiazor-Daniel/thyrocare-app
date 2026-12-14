import crypto from "node:crypto";
import { env } from "@/lib/env";
import { runScheduledWork } from "@/lib/scheduler";

export const dynamic = "force-dynamic";

/**
 * External scheduler entry point. Works when the process cannot run timers
 * (serverless, a paused container) and alongside the in-process interval.
 * Auth: `Authorization: Bearer $CRON_SECRET` or `?token=$CRON_SECRET`.
 */
function authorized(req: Request): boolean {
  if (!env.cronSecret) return false;
  const header = req.headers.get("authorization") ?? "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7) : "";
  const query = new URL(req.url).searchParams.get("token") ?? "";
  const given = bearer || query;
  const a = Buffer.from(given);
  const b = Buffer.from(env.cronSecret);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function tick(req: Request) {
  if (!authorized(req)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const result = await runScheduledWork();
  return Response.json({ ok: true, ...result }, { headers: { "cache-control": "no-store" } });
}

export async function GET(req: Request) {
  return tick(req);
}

export async function POST(req: Request) {
  return tick(req);
}
