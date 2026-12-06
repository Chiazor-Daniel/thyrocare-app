import { beforeEach, describe, expect, it } from "vitest";
import { inc, renderMetrics, resetMetrics, setGauge } from "@/lib/metrics";

beforeEach(() => resetMetrics());

describe("prometheus exposition", () => {
  it("renders counters with sorted, escaped labels", () => {
    inc("thyrocare_actions_total", "actions", { action: "checkin", outcome: 'ok"quote' });
    inc("thyrocare_actions_total", "actions", { action: "checkin", outcome: 'ok"quote' });
    const text = renderMetrics();
    expect(text).toContain('# TYPE thyrocare_actions_total counter');
    expect(text).toContain('thyrocare_actions_total{action="checkin",outcome="ok\\"quote"} 2');
  });

  it("renders gauges as the latest absolute value", () => {
    setGauge("thyrocare_sse_connections", "connections", { role: "patient" }, 3);
    setGauge("thyrocare_sse_connections", "connections", { role: "patient" }, 1);
    expect(renderMetrics()).toContain('thyrocare_sse_connections{role="patient"} 1');
  });

  it("always reports process and service identity", () => {
    const text = renderMetrics();
    expect(text).toMatch(/thyrocare_uptime_seconds \d/);
    expect(text).toContain("thyrocare_process_rss_bytes");
    expect(text).toContain('thyrocare_info{env="test"} 1');
  });
});
