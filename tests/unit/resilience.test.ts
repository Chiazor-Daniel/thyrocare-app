import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CircuitBreaker, fetchWithRetry, withBusyRetry } from "@/lib/resilience";
import { consume, resetRateLimits } from "@/lib/rate-limit";

describe("withBusyRetry", () => {
  it("retries a briefly locked database, then returns the value", () => {
    let attempts = 0;
    const value = withBusyRetry(() => {
      attempts += 1;
      if (attempts < 3) throw new Error("database is locked");
      return "ok";
    });
    expect(value).toBe("ok");
    expect(attempts).toBe(3);
  });

  it("rethrows anything that is not a lock error", () => {
    expect(() =>
      withBusyRetry(() => {
        throw new Error("no such column");
      })
    ).toThrow("no such column");
  });
});

describe("CircuitBreaker", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("opens after the threshold and allows one probe after the cooldown", async () => {
    const breaker = new CircuitBreaker({ name: "test", threshold: 2, cooldownMs: 1000 });
    const fail = () => Promise.reject(new Error("down"));

    await expect(breaker.call(fail)).rejects.toThrow("down");
    expect(breaker.state).toBe("closed");
    await expect(breaker.call(fail)).rejects.toThrow("down");
    expect(breaker.state).toBe("open");

    await expect(breaker.call(() => Promise.resolve(1))).rejects.toThrow("circuit is open");

    vi.advanceTimersByTime(1001);
    expect(breaker.state).toBe("half-open");
    await expect(breaker.call(() => Promise.resolve(7))).resolves.toBe(7);
    expect(breaker.state).toBe("closed");
  });
});

describe("fetchWithRetry", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("retries a 5xx and returns the later success", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("busy", { status: 503 }))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await fetchWithRetry("http://example.test/hook", {}, { baseDelayMs: 1 });
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not retry a 4xx", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("gone", { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await fetchWithRetry("http://example.test/hook", {}, { baseDelayMs: 1 });
    expect(response.status).toBe(404);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("gives up after the retry budget", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchWithRetry("http://example.test/hook", {}, { retries: 1, baseDelayMs: 1 })).rejects.toThrow(
      "ECONNREFUSED"
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("rate limiter", () => {
  beforeEach(() => resetRateLimits());

  it("allows up to the limit, then reports when to retry", () => {
    expect(consume("signin:a@test", 2, 60_000).ok).toBe(true);
    expect(consume("signin:a@test", 2, 60_000).ok).toBe(true);
    const blocked = consume("signin:a@test", 2, 60_000);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("keeps keys independent and resets after the window", () => {
    vi.useFakeTimers();
    try {
      expect(consume("a", 1, 1000).ok).toBe(true);
      expect(consume("a", 1, 1000).ok).toBe(false);
      expect(consume("b", 1, 1000).ok).toBe(true);
      vi.advanceTimersByTime(1001);
      expect(consume("a", 1, 1000).ok).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
