import { Writable } from "node:stream";
import pino from "pino";
import { describe, expect, it } from "vitest";
import { log, REDACT_PATHS } from "@/lib/log";

describe("structured logger", () => {
  it("tags every line with the service and honours LOG_LEVEL", () => {
    expect(log.bindings()).toMatchObject({ service: "thyrocare", env: "test" });
    expect(log.level).toBe("info");
  });

  it("redacts credentials, cookies and free-text notes", () => {
    let line = "";
    const sink = new Writable({
      write(chunk, _encoding, done) {
        line += chunk.toString();
        done();
      },
    });
    const probe = pino({ redact: { paths: REDACT_PATHS, censor: "[redacted]" } }, sink);
    probe.info({ password: "hunter2", note: "private", cookie: "tc_session=abc", req: { headers: { cookie: "tc_session=abc" } } }, "probe");
    expect(line).toContain("probe");
    expect(line).not.toContain("hunter2");
    expect(line).not.toContain("private");
    expect(line).not.toContain("tc_session=abc");
  });
});
