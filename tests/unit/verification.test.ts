import http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { env } from "@/lib/env";
import { verifyRegistration } from "@/lib/verification";

const mutableEnv = env as unknown as { clinicianVerifyUrl?: string; clinicianVerifyToken?: string };

afterEach(() => {
  mutableEnv.clinicianVerifyUrl = undefined;
  mutableEnv.clinicianVerifyToken = undefined;
});

describe("clinician verification adapter", () => {
  it("uses the clinic attestation when no registry is configured", async () => {
    expect(await verifyRegistration({ name: "Dr Test", licenseId: "X-1" })).toEqual({
      verified: true,
      source: "clinic",
      reference: null,
    });
  });

  it("accepts a registry verification and keeps its reference", async () => {
    const server = http.createServer((req, res) => {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ verified: true, reference: "REG-42" }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    mutableEnv.clinicianVerifyUrl = `http://127.0.0.1:${port}/verify`;
    try {
      expect(await verifyRegistration({ name: "Dr Test", licenseId: "X-1" })).toEqual({
        verified: true,
        source: "registry",
        reference: "REG-42",
      });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("refuses when the registry says no or is unavailable", async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ verified: false }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    mutableEnv.clinicianVerifyUrl = `http://127.0.0.1:${port}/verify`;
    try {
      const denied = await verifyRegistration({ name: "Dr Test", licenseId: "X-1" });
      expect(denied.verified).toBe(false);
      expect(denied.source).toBe("registry");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    mutableEnv.clinicianVerifyUrl = "http://127.0.0.1:1/verify";
    const down = await verifyRegistration({ name: "Dr Test", licenseId: "X-1" });
    expect(down.verified).toBe(false);
    expect(down.error).toBeTruthy();
  });
});
