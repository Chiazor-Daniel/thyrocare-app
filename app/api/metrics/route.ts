import crypto from "node:crypto";
import { env } from "@/lib/env";
import { renderMetrics } from "@/lib/metrics";
import { renderProductMetrics } from "@/lib/product-metrics";

export const dynamic = "force-dynamic";

function authorized(req: Request): boolean {
  if (!env.metricsToken) return !env.isProd; // no public metrics endpoint in production unless a token is configured
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${env.metricsToken}`);
  return given.length === want.length && crypto.timingSafeEqual(given, want);
}

export async function GET(req: Request) {
  if (!authorized(req)) return new Response("Not found", { status: 404 });
  return new Response(renderMetrics() + renderProductMetrics(), {
    headers: {
      "content-type": "text/plain; version=0.0.4; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
