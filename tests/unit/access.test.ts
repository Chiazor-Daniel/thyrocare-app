import { describe, expect, it } from "vitest";
import { activeGrant, canReadPatient, grantScope, type Grant } from "@/lib/access";
import { db } from "../helpers/db";

describe("share-grant access control", () => {
  it("lets the seeded clinician read a granted patient inside scope", () => {
    expect(activeGrant(3, 2)).not.toBeNull();
    expect(canReadPatient(3, 2, "summary")).toBe(true);
    expect(canReadPatient(3, 2, "labs")).toBe(true);
    expect(canReadPatient(3, 2, "original_files")).toBe(true);
  });

  it("denies a patient with no grant", () => {
    expect(activeGrant(3, 1)).toBeNull();
    expect(canReadPatient(3, 1, "summary")).toBe(false);
  });

  it("ignores expired and revoked grants", () => {
    const now = new Date();
    const past = new Date(now.getTime() - 60_000).toISOString();
    const future = new Date(now.getTime() + 60_000).toISOString();
    const scope = JSON.stringify({ scope: ["summary"] });
    db.prepare(
      `INSERT INTO share_grants (patient_id, clinician_id, scope_json, created_at, expires_at, revoked_at)
       VALUES (1, 3, ?, ?, ?, NULL)`
    ).run(scope, now.toISOString(), past);
    db.prepare(
      `INSERT INTO share_grants (patient_id, clinician_id, scope_json, created_at, expires_at, revoked_at)
       VALUES (1, 3, ?, ?, ?, ?)`
    ).run(scope, now.toISOString(), future, now.toISOString());

    expect(activeGrant(3, 1)).toBeNull();
    expect(canReadPatient(3, 1, "summary")).toBe(false);
  });

  it("never widens scope beyond the grant", () => {
    const grant = activeGrant(3, 2) as Grant;
    expect(grantScope({ ...grant, scope_json: JSON.stringify({ scope: ["summary"] }) })).toEqual(["summary"]);
    expect(grantScope({ ...grant, scope_json: "not json" })).toEqual([]);
    expect(grantScope({ ...grant, scope_json: JSON.stringify({}) })).toEqual([]);
  });
});
