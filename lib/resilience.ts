/**
 * Small failure-containment helpers for outbound calls and SQLite writes.
 * Nothing here retries user input or hides a validation error.
 */

export class CircuitBreaker {
  private failures = 0;
  private lastFailureAt = 0;

  constructor(private readonly opts: { name: string; threshold: number; cooldownMs: number }) {}

  get state(): "closed" | "open" | "half-open" {
    if (this.failures < this.opts.threshold) return "closed";
    return Date.now() - this.lastFailureAt >= this.opts.cooldownMs ? "half-open" : "open";
  }

  async call<T>(fn: () => Promise<T>): Promise<T> {
    if (this.state === "open") throw new Error(`${this.opts.name} circuit is open`);
    try {
      const value = await fn();
      this.failures = 0;
      return value;
    } catch (err) {
      this.failures += 1;
      this.lastFailureAt = Date.now();
      throw err;
    }
  }
}

export type RetryOptions = {
  retries?: number;
  timeoutMs?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Fetch with a per-attempt timeout. Retries network errors, 429 and 5xx only. */
export async function fetchWithRetry(
  input: string | URL,
  init: RequestInit = {},
  opts: RetryOptions = {}
): Promise<Response> {
  const { retries = 2, timeoutMs = 3000, baseDelayMs = 200, maxDelayMs = 5000 } = opts;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (response.status < 500 && response.status !== 429) return response;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (err) {
      lastError = err;
    }
    if (attempt < retries) {
      const ceiling = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
      await sleep(ceiling / 2 + Math.random() * (ceiling / 2));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("fetch failed");
}

/** Retries a synchronous SQLite write when the database is briefly locked. */
export function withBusyRetry<T>(fn: () => T, retries = 3): T {
  for (let attempt = 0; ; attempt++) {
    try {
      return fn();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (attempt >= retries || !/SQLITE_BUSY|database is locked/i.test(message)) throw err;
      const ms = 25 * 2 ** attempt;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
    }
  }
}
