import crypto from "node:crypto";
import { subscribe } from "@/lib/events";
import { gaugeAdd } from "@/lib/metrics";
import { userFromRequest } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * Per-user SSE stream. Frames say what changed ("checkin", "dose", "lab",
 * "access") and the client refreshes the server-rendered page to fetch it.
 */
export async function GET(req: Request) {
  const user = userFromRequest(req);
  if (!user) return new Response("Unauthorized", { status: 401 });

  const encoder = new TextEncoder();
  let closed = false;
  let unsubscribe = () => {};
  let heartbeat: ReturnType<typeof setInterval> | undefined;

  const stream = new ReadableStream({
    start(controller) {
      const send = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };
      const cleanup = () => {
        if (closed) return;
        closed = true;
        if (heartbeat) clearInterval(heartbeat);
        unsubscribe();
        gaugeAdd("thyrocare_sse_connections", "Open SSE connections by role", { role: user.role }, -1);
        try {
          controller.close();
        } catch {
          // already closed by the client
        }
      };

      send("retry: 3000\n\n");
      send(`event: ready\ndata: ${JSON.stringify({ at: new Date().toISOString() })}\n\n`);
      unsubscribe = subscribe(user.id, (event) => send(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`));
      gaugeAdd("thyrocare_sse_connections", "Open SSE connections by role", { role: user.role }, 1);
      heartbeat = setInterval(() => send(`: ping ${Date.now()}\n\n`), 20_000);
      req.signal.addEventListener("abort", cleanup, { once: true });
    },
    cancel() {
      if (closed) return;
      closed = true;
      if (heartbeat) clearInterval(heartbeat);
      unsubscribe();
      gaugeAdd("thyrocare_sse_connections", "Open SSE connections by role", { role: user.role }, -1);
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
      "x-request-id": crypto.randomUUID(),
    },
  });
}
