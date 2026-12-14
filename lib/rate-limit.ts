import { db, tx } from "./db";

/**
 * Durable fixed-window limiter. SQLite is the shared store, so the count
 * survives a restart and two processes on the same host see the same bucket.
 * For hosts that do not share a database, put this behind Redis instead.
 */

export type LimitResult = { ok: true } | { ok: false; retryAfterSeconds: number };

let calls = 0;

export function consume(key: string, limit: number, windowMs: number): LimitResult {
  const now = Date.now();
  const result = tx(() => {
    const row = db.prepare("SELECT count, reset_at FROM rate_limits WHERE key = ?").get(key) as
      | { count: number; reset_at: number }
      | undefined;

    if (!row || row.reset_at <= now) {
      db.prepare(
        `INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?)
         ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = excluded.reset_at`
      ).run(key, now + windowMs);
      return { ok: true as const };
    }

    if (row.count >= limit) {
      return { ok: false as const, retryAfterSeconds: Math.max(1, Math.ceil((row.reset_at - now) / 1000)) };
    }

    db.prepare("UPDATE rate_limits SET count = count + 1 WHERE key = ?").run(key);
    return { ok: true as const };
  });

  // Cheap periodic cleanup; the table is small and indexed on reset_at.
  if (++calls % 500 === 0) {
    try {
      db.prepare("DELETE FROM rate_limits WHERE reset_at < ?").run(now - 24 * 3600_000);
    } catch {
      // A failed cleanup must never fail the rate-limit decision.
    }
  }
  return result;
}

/** Test seam. */
export function resetRateLimits() {
  db.prepare("DELETE FROM rate_limits").run();
}
