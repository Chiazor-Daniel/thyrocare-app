import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({
  env: { alertWebhookUrl: "http://alerts.test/hook", nodeEnv: "test" },
}));
vi.mock("@/lib/log", () => ({ log: { warn: vi.fn(), error: vi.fn() } }));

const { sendAlert } = await import("@/lib/alerts");

describe("sendAlert", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("posts the event and detail to the webhook", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await sendAlert("request_failed", { path: "/records" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as Record<string, unknown>;
    expect(body.event).toBe("request_failed");
    expect(body.path).toBe("/records");
  });

  it("never throws when the webhook is unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("ECONNREFUSED")));
    await expect(sendAlert("request_failed")).resolves.toBeUndefined();
  });

  it("stops calling a dead webhook once the breaker opens", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"));
    vi.stubGlobal("fetch", fetchMock);

    for (let i = 0; i < 5; i++) await sendAlert("request_failed");

    // Two attempts per call (one retry), then the breaker is open for the rest.
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(6);
  });
});
