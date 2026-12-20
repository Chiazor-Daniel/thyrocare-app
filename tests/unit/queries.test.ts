import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import {
  ensureDoseToday,
  fmtDate,
  fmtTime,
  getDoseToday,
  getMedication,
  labTrends,
  latestEntry,
  latestResult,
  localDate,
  localDateIn,
  patientOverview,
  patientTimezone,
  pendingResult,
  weekStrip,
} from "@/lib/queries";
import { doseInstantOn } from "@/lib/schedule";

describe("date helpers", () => {
  it("formats a local calendar date", () => {
    expect(localDate(new Date(2026, 10, 28, 15, 4))).toBe("2026-11-28");
    expect(localDate(new Date(2026, 0, 5))).toBe("2026-01-05");
  });

  it("uses the requested timezone", () => {
    const instant = new Date("2026-11-28T23:30:00Z");
    expect(localDateIn(instant, "Africa/Lagos")).toBe("2026-11-29");
    expect(localDateIn(instant, "UTC")).toBe("2026-11-28");
  });

  it("prints dates and times for humans", () => {
    expect(fmtDate("2026-11-28T09:00:00Z")).toBe("28 Nov");
    expect(fmtTime("08:05")).toBe("8:05 AM");
    expect(fmtTime("12:00")).toBe("12:00 PM");
    expect(fmtTime("13:45")).toBe("1:45 PM");
    expect(fmtTime("00:00")).toBe("12:00 AM");
  });
});

describe("patient data", () => {
  it("falls back to Berlin when no timezone is stored", () => {
    expect(patientTimezone(1)).toBe("Europe/Berlin");
    expect(patientTimezone(9999)).toBe("Europe/Berlin");
  });

  it("returns the first medication with its schedule", () => {
    const med = getMedication(1);
    expect(med?.name).toBeTruthy();
    expect(med?.schedule_id).toBeTypeOf("number");
    expect(JSON.parse(med!.times_json)).toBeInstanceOf(Array);
    expect(getMedication(9999)).toBeUndefined();
  });

  it("finds today's earliest dose, ignoring other days", () => {
    const med = getMedication(2)!;
    db.prepare("DELETE FROM dose_events WHERE patient_id = 2").run();
    const tz = patientTimezone(2);
    const today = localDateIn(new Date(), tz);
    const earlier = doseInstantOn(today, "07:00", tz)!;
    const later = doseInstantOn(today, "20:00", tz)!;
    const [y, m, d] = today.split("-").map(Number) as [number, number, number];
    const yesterdayDate = new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
    const yesterday = doseInstantOn(yesterdayDate, "23:00", tz)!;
    const insert = db.prepare(
      "INSERT INTO dose_events (schedule_id, patient_id, scheduled_at, response_status) VALUES (?, 2, ?, 'taken')"
    );
    insert.run(med.schedule_id, later.toISOString());
    insert.run(med.schedule_id, earlier.toISOString());
    insert.run(med.schedule_id, yesterday.toISOString());
    expect(getDoseToday(2)?.scheduled_at).toBe(earlier.toISOString());
  });

  it("creates today's doses once and leaves them alone on a second call", () => {
    const med = getMedication(2)!;
    db.prepare("DELETE FROM dose_events WHERE patient_id = 2").run();
    ensureDoseToday(2);
    const count = () =>
      (db.prepare("SELECT count(*) AS n FROM dose_events WHERE patient_id = 2").get() as { n: number }).n;
    expect(count()).toBe((JSON.parse(med.times_json) as string[]).length);
    ensureDoseToday(2);
    expect(count()).toBe((JSON.parse(med.times_json) as string[]).length);
  });

  it("returns only confirmed current results by default", () => {
    const tsh = latestResult(1, "TSH");
    expect(tsh?.value_text).toBe("3.2");
    expect(tsh?.report_id).toBeTypeOf("number");
    expect(latestResult(1, "NOPE")).toBeUndefined();
  });

  it("keeps an unconfirmed result out of latestResult and exposes it only as pending", () => {
    const original = db.prepare("SELECT confirmed_at FROM lab_results WHERE report_id = 2 AND test_code = 'TSH'").get() as {
      confirmed_at: string;
    };
    try {
      db.prepare("UPDATE lab_results SET confirmed_at = NULL WHERE report_id = 2 AND test_code = 'TSH'").run();
      expect(latestResult(1, "TSH")?.value_text).toBe("3.8");
      expect(pendingResult(1, "TSH")).toMatchObject({ value_text: "3.2", report_id: 2, unit: "mIU/L" });
    } finally {
      db.prepare("UPDATE lab_results SET confirmed_at = ? WHERE report_id = 2 AND test_code = 'TSH'").run(original.confirmed_at);
    }
  });

  it("keeps one trend point per sample date at the highest version", () => {
    const report = db
      .prepare("INSERT INTO lab_reports (patient_id, laboratory_name, sample_date, uploaded_at) VALUES (1, 'Lab', '2026-10-01', '2026-10-02') RETURNING id")
      .get() as { id: number };
    const insert = db.prepare(
      `INSERT INTO lab_results (report_id, version, test_code, value_text, value_num, unit, ref_text, confirmed_at)
       VALUES (?, ?, 'TSH', ?, ?, 'mIU/L', '0.3–4.2', '2026-10-02')`
    );
    insert.run(report.id, 1, "9.9", 9.9);
    insert.run(report.id, 2, "4.4", 4.4);
    const trend = labTrends(1).find((t) => t.code === "TSH")!;
    expect(trend.unit).toBe("mIU/L");
    const point = trend.points.find((p) => p.date === "2026-10-01")!;
    expect(point.value).toBe(4.4);
    expect(trend.points.map((p) => p.date)).toEqual([...trend.points.map((p) => p.date)].sort());
  });

  it("builds a seven-day strip ending today", () => {
    const days = weekStrip(1);
    expect(days).toHaveLength(7);
    expect(days[6].today).toBe(true);
    expect(days.slice(0, 6).every((d) => !d.today)).toBe(true);
  });

  it("returns the latest check-in with its items", () => {
    const entry = latestEntry(1);
    expect(entry?.id).toBeTypeOf("number");
    expect(Array.isArray(entry?.items)).toBe(true);
    expect(latestEntry(9999)).toBeNull();
  });

  it("assembles a patient overview", () => {
    const overview = patientOverview(1);
    expect(overview.user?.display_name).toBeTruthy();
    expect(overview.profile?.condition).toMatch(/hypo|hyper/);
    expect(overview.meds.length).toBeGreaterThan(0);
    expect(overview.entries[0].items.every((i) => i.entry_id === overview.entries[0].id)).toBe(true);
  });
});
