import type { Instrumentation } from "next";
import { sendAlert } from "@/lib/alerts";
import { log } from "@/lib/log";

/** Next calls this for every uncaught server error; alerting must never throw. */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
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
