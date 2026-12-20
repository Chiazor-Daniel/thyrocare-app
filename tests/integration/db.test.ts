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
    // 8 seeded results + three earlier panels (3 tests each) for each of the two demo patients
    expect(db.prepare("SELECT count(*) AS c FROM lab_results").get()).toEqual({ c: 26 });
  });

  it("keeps the patient's timezone", () => {
    expect(patientTimezone(1)).toBe("Europe/Berlin");
    expect(patientTimezone(999)).toBe("Europe/Berlin");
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

describe("demo history for the charts", () => {
  it("gives each demo patient a plottable trend with units that match", async () => {
    const { labTrends } = await import("@/lib/queries");
    for (const patientId of [1, 2]) {
      const tsh = labTrends(patientId).filter((t) => t.code === "TSH");
      expect(tsh).toHaveLength(1);
      expect(tsh[0].points.length).toBeGreaterThanOrEqual(4);
      const dates = tsh[0].points.map((p) => p.date);
      expect([...dates].sort()).toEqual(dates);
    }
    // the demo hypothyroid patient's TSH falls on treatment, the hyperthyroid patient's rises
    const first = (id: number) => labTrends(id).find((t) => t.code === "TSH")!.points;
    expect(first(1)[0].value).toBeGreaterThan(first(1).at(-1)!.value);
    expect(first(2)[0].value).toBeLessThan(first(2).at(-1)!.value);
  });

  it("seeds two weeks of heart rate once, and never twice", () => {
    const count = () => (db.prepare("SELECT count(*) AS c FROM sensor_readings WHERE patient_id = 1").get() as { c: number }).c;
    expect(count()).toBe(14);
  });
});
