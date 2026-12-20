import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";

// The demo set is English names in Berlin; the rename also migrates databases seeded as Lagos.
describe("demo identity", () => {
  it("seeds English names, a Berlin clinic and the Berlin time zone", () => {
    const name = (email: string) => (db.prepare("SELECT display_name AS n FROM users WHERE email = ?").get(email) as { n: string }).n;
    expect(name("emma@demo.local")).toBe("Emma Clarke");
    expect(name("james@demo.local")).toBe("Dr James Whitmore");
    expect(db.prepare("SELECT name, timezone FROM clinics WHERE id = 1").get()).toEqual({ name: "Berlin Endocrine Clinic", timezone: "Europe/Berlin" });
    expect(db.prepare("SELECT timezone FROM patient_profiles WHERE user_id = 1").get()).toEqual({ timezone: "Europe/Berlin" });
  });

  it("no Nigerian placeholder is left in the demo rows", () => {
    const rows = JSON.stringify([
      db.prepare("SELECT display_name, email FROM users").all(),
      db.prepare("SELECT name FROM clinics").all(),
      db.prepare("SELECT laboratory_name FROM lab_reports").all(),
    ]);
    expect(rows).not.toMatch(/lagos|nigeria|amara|adaeze|okonkwo|balogun/i);
  });
});
