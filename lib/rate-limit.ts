/**
 * In-process fixed-window limiter. globalThis lets proxy, actions and route
 * handlers (separate module graphs) share one map. Single-instance only:
 * shortcut, move to a shared store if the app ever runs more than one replica.
 */

type Bucket = { count: number; resetAt: number };
const store = globalThis as unknown as { __tcRate?: Map<string, Bucket> };
const buckets: Map<string, Bucket> = (store.__tcRate ??= new Map());

export type LimitResult = { ok: true } | { ok: false; retryAfterSeconds: number };

export function consume(key: string, limit: number, windowMs: number): LimitResult {
  const now = Date.now();
  const bucket = buckets.get(key);

  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    if (buckets.size > 10_000) {
      for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
    }
    return { ok: true };
  }

  if (bucket.count >= limit) {
    return { ok: false, retryAfterSeconds: Math.ceil((bucket.resetAt - now) / 1000) };
  }
  bucket.count += 1;
  return { ok: true };
}

/** Test seam. */
export function resetRateLimits() {
  buckets.clear();
}
