import type { Instrumentation } from "next";

/** Runs once per server start (Node runtime). Scheduler is opt-in. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Open the database at boot so migrations run and a clean install prints its first-admin setup link.
  try {
    const { db } = await import("@/lib/db");
    db.prepare("SELECT 1").get();
  } catch (err) {
    console.error("[thyrocare] database failed to open at startup", err);
  }
  const { startScheduler } = await import("@/lib/scheduler");
  startScheduler();
}

/**
 * Next compiles this file for both runtimes. The logger and alert transport are
 * Node-only, so they are imported inside the Node guard; the edge bundle never
 * pulls in node:crypto or node:fs.
 */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const [{ log }, { sendAlert }] = await Promise.all([import("@/lib/log"), import("@/lib/alerts")]);
  const message = err instanceof Error ? err.message : String(err);
  const requestId = request.headers["x-request-id"];

  log.error(
    { err: message, method: request.method, path: request.path, route: context.routePath, routeType: context.routeType, requestId },
    "request failed"
  );

  await sendAlert("request_failed", {
    message,
    method: request.method,
    path: request.path,
    route: context.routePath,
    routeType: context.routeType,
    requestId,
  });
};
