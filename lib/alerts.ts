import { env } from "./env";
import { log } from "./log";
import { inc } from "./metrics";
import { CircuitBreaker, fetchWithRetry } from "./resilience";

const breaker = new CircuitBreaker({ name: "alert_webhook", threshold: 3, cooldownMs: 30_000 });

/**
 * Fire-and-forget ops alert. Never throws: a dead webhook must not fail the
 * request or page render that triggered it.
 */
export async function sendAlert(event: string, detail: Record<string, unknown> = {}): Promise<void> {
  const url = env.alertWebhookUrl;
  if (!url) return;

  try {
    const response = await breaker.call(() =>
      fetchWithRetry(
        url,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ event, at: new Date().toISOString(), environment: env.nodeEnv, ...detail }),
        },
        { retries: 1, timeoutMs: 2500 }
      )
    );
    if (!response.ok) throw new Error(`webhook HTTP ${response.status}`);
    inc("thyrocare_alerts_total", "Alert webhook deliveries", { event, outcome: "sent" });
  } catch (err) {
    inc("thyrocare_alerts_total", "Alert webhook deliveries", { event, outcome: "failed" });
    log.warn({ err: err instanceof Error ? err.message : String(err), event }, "alert webhook failed");
  }
}
