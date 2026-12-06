import path from "node:path";
import { describe, expect, it } from "vitest";
import { audit, copyLabFile, uploadsDir } from "@/lib/db";
import { latestResult, patientTimezone } from "@/lib/queries";
import { db, userCount } from "../helpers/db";

describe("database bootstrap", () => {
  it("creates the schema and seeds the demo once", () => {
    expect(userCount()).toBe(5);
    const roles = db.prepare("SELECT role, count(*) AS c FROM users GROUP BY role ORDER BY role").all() as {
      role: string;
      c: number;
    }[];
    expect(roles).toEqual([
      { role: "clinic_admin", c: 1 },
      { role: "clinician", c: 1 },
      { role: "patient", c: 2 },
      { role: "system_admin", c: 1 },
    ]);
    expect(db.prepare("SELECT count(*) AS c FROM clinics").get()).toEqual({ c: 1 });
    expect(db.prepare("SELECT count(*) AS c FROM medications").get()).toEqual({ c: 2 });
    expect(db.prepare("SELECT count(*) AS c FROM lab_results").get()).toEqual({ c: 5 });
  });

  it("keeps the patient's timezone", () => {
    expect(patientTimezone(1)).toBe("Africa/Lagos");
    expect(patientTimezone(999)).toBe("Africa/Lagos");
  });

  it("returns only the current confirmed lab value", () => {
    const tsh = latestResult(1, "TSH");
    expect(tsh).toMatchObject({ value_text: "3.2", unit: "mIU/L", version: 1 });
    expect(latestResult(1, "TSH", false)).toMatchObject({ value_text: "3.2" });
  });

  it("appends an audit row for sensitive actions", () => {
    const before = (db.prepare("SELECT count(*) AS c FROM audit_events").get() as { c: number }).c;
    audit(3, 2, "patient.viewed", "user", 2, { from: "test" });
    const after = (db.prepare("SELECT count(*) AS c FROM audit_events").get() as { c: number }).c;
    expect(after).toBe(before + 1);
  });

  it("copies a lab file and records its digest", () => {
    const fixture = "fixtures/labs/thyroid-panel-28-nov.png";
    const dest = copyLabFile(1, 1, fixture, "../unsafe name.png");
    const row = db
      .prepare("SELECT filename, sha256 FROM lab_files WHERE storage_path = ?")
      .get(dest) as { filename: string; sha256: string };
    expect(row.filename).toBe("../unsafe name.png");
    expect(row.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(path.dirname(dest)).toBe(uploadsDir);
  });
});
