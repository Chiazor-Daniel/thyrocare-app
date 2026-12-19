import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// A real install: demo mode off, empty database, one bootstrap administrator.
const saved = { ...process.env };
let db: typeof import("@/lib/db").db;
const logged: string[] = [];

beforeAll(async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "thyrocare-clean-"));
  process.env.TC_DB_PATH = path.join(dir, "clean.db");
  process.env.TC_UPLOADS_DIR = path.join(dir, "uploads");
  process.env.DEMO_MODE = "0";
  process.env.BOOTSTRAP_ADMIN_EMAIL = "Owner@Hospital.example";
  process.env.BOOTSTRAP_ADMIN_NAME = "Ada Owner";
  vi.resetModules();
  const info = console.info;
  console.info = (m: unknown) => { logged.push(String(m)); };
  try {
    ({ db } = await import("@/lib/db"));
    db.prepare("SELECT 1").get(); // the database opens on first use
  } finally {
    console.info = info;
  }
});

afterAll(() => {
  process.env = saved;
});

describe("clean install (DEMO_MODE=0)", () => {
  it("seeds no demo people, clinics or patient data", () => {
    const users = db.prepare("SELECT email, role FROM users").all() as { email: string; role: string }[];
    expect(users).toEqual([{ email: "owner@hospital.example", role: "system_admin" }]);
    expect(db.prepare("SELECT count(*) AS c FROM clinics").get()).toEqual({ c: 0 });
    expect(db.prepare("SELECT count(*) AS c FROM medications").get()).toEqual({ c: 0 });
  });

  it("creates the first administrator without a password and logs a one-time setup link", () => {
    const admin = db.prepare("SELECT password_hash, reset_token_hash, reset_expires_at FROM users").get() as {
      password_hash: string | null;
      reset_token_hash: string | null;
      reset_expires_at: string | null;
    };
    expect(admin.password_hash).toBeNull();
    expect(admin.reset_token_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(Date.parse(admin.reset_expires_at!)).toBeGreaterThan(Date.now());
    expect(logged.join("\n")).toMatch(/\/reset-password\?token=/);
  });
});
