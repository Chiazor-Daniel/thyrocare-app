import Link from "next/link";
import crypto from "node:crypto";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import { fmtDate, getMedication, patientTimezone } from "@/lib/queries";
import DoseCalendar from "@/components/DoseCalendar";
import { fmtFullDate, when } from "@/lib/when";
import { appointmentForPatient } from "@/lib/care";
import { adherenceSummary } from "@/lib/rules";
import LabTable from "@/components/LabTable";
import PrintButton from "@/components/PrintButton";
import AiAssist from "@/components/AiAssist";
import { summariseVisit } from "@/app/ai-actions";
import { aiAvailable } from "@/lib/ai";
import type { DoseEventRow, LabReportRow, LabResultRow, SymptomEntryRow, SymptomItemRow } from "@/lib/types";

export default async function Preview({
  searchParams,
}: {
  searchParams: Promise<{ days?: string; types?: string | string[]; appt?: string }>;
}) {
  const u = await requirePatient();
  const sp = await searchParams;
  const days = [30, 90, 365].includes(Number(sp.days)) ? Number(sp.days) : 90;
  const typesRaw = sp.types === undefined ? ["symptoms", "doses", "labs"] : Array.isArray(sp.types) ? sp.types : [sp.types];
  const types = typesRaw.filter((t) => ["symptoms", "doses", "labs"].includes(t));
  const tz = patientTimezone(u.id);
  const appointment = sp.appt ? appointmentForPatient(u.id, Number(sp.appt)) : undefined;

  const to = new Date();
  const from = new Date(to.getTime() - days * 864e5);
  const fromISO = from.toISOString();
  const toISO = to.toISOString();
  const fromDay = fromISO.slice(0, 10);
  const toDay = toISO.slice(0, 10);
  const med = getMedication(u.id);
  const profile = db.prepare("SELECT condition FROM patient_profiles WHERE user_id = ?").get(u.id) as { condition?: string } | undefined;

  const entries = types.includes("symptoms")
    ? (db
        .prepare("SELECT * FROM symptom_entries WHERE patient_id = ? AND captured_at >= ? AND captured_at <= ? ORDER BY captured_at")
        .all(u.id, fromISO, toISO) as SymptomEntryRow[])
    : [];
  const items = entries.length
    ? (db
        .prepare(`SELECT * FROM symptom_items WHERE entry_id IN (${entries.map(() => "?").join(",")})`)
        .all(...entries.map((e) => e.id)) as SymptomItemRow[])
    : [];

  const doses = types.includes("doses")
    ? (db
        .prepare("SELECT * FROM dose_events WHERE patient_id = ? AND scheduled_at >= ? AND scheduled_at <= ? ORDER BY scheduled_at")
        .all(u.id, fromISO, toISO) as DoseEventRow[])
    : [];
  const adherence = adherenceSummary(u.id, fromISO, toISO);

  const reports = types.includes("labs")
    ? (db
        .prepare("SELECT * FROM lab_reports WHERE patient_id = ? AND sample_date >= ? AND sample_date <= ? ORDER BY sample_date")
        .all(u.id, fromDay, toDay) as LabReportRow[])
    : [];
  const results = reports.length
    ? (db
        .prepare(
          `SELECT * FROM lab_results WHERE is_current = 1 AND confirmed_at IS NOT NULL AND report_id IN (${reports.map(() => "?").join(",")}) ORDER BY id`
        )
        .all(...reports.map((r) => r.id)) as LabResultRow[])
    : [];

  const generated = new Date().toLocaleString("en-GB", {
    timeZone: tz,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  // Deterministic over record identities and values only, so the same selection
  // of records always prints the same digest.
  const digest = crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        patient: u.id,
        appointment: appointment?.id ?? null,
        appointmentAt: appointment?.scheduled_for ?? null,
        days,
        types: [...types].sort(),
        entries: entries.map((e) => [e.id, e.captured_at]),
        doses: doses.map((d) => [d.id, d.response_status]),
        results: results.map((r) => [r.id, r.test_code, r.value_text, r.unit]),
      })
    )
    .digest("hex")
    .slice(0, 16);

  const aiOn = await aiAvailable();

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <Link className="back no-print" href="/prepare">← Visits</Link>
          <h1 className="page-title">Visit summary</h1>
          <p className="page-sub">
            {appointment
              ? `For ${when(appointment.scheduled_for, tz, { weekday: "long", day: "numeric", month: "long" })}${appointment.clinician ? ` with ${appointment.clinician}` : ""}`
              : `${fmtFullDate(fromISO, tz)} to ${fmtFullDate(toISO, tz)}`}
          </p>
        </div>
        <div className="page-head-actions no-print">
          <a className="btn btn--primary btn--small" href={`/api/report?${new URLSearchParams([["days", String(days)], ...types.map((t) => ["types", t])])}`}>Download PDF</a>
          <PrintButton />
        </div>
      </header>

      <div className="wrap wrap--read">
        <dl className="facts">
          <div><dt>Patient</dt><dd>{u.display_name}</dd></div>
          <div><dt>Condition</dt><dd>{profile?.condition === "hyper" ? "Hyperthyroidism" : profile?.condition === "hypo" ? "Hypothyroidism" : "Not recorded"}<small>entered by the patient</small></dd></div>
          {med && <div><dt>Medication</dt><dd>{med.name} {med.dose_value} {med.dose_unit}<small>{(JSON.parse(med.times_json) as string[]).join(" and ")}{med.instructions ? `, ${med.instructions.toLowerCase()}` : ""}</small></dd></div>}
          {appointment?.patient_note && <div className="facts-wide"><dt>Wants to ask</dt><dd>{appointment.patient_note}</dd></div>}
        </dl>
        {aiOn && <AiAssist label="Write a short summary" action={summariseVisit.bind(null, days)} />}

        <article className="sheet preview-sheet">
        {types.includes("symptoms") && (
          <section className="sheet-sec">
            <h2 className="section-title">Check-ins</h2>
            {entries.length === 0 ? (
              <p className="empty">No check-ins in this range.</p>
            ) : (
              <table className="data checks">
                <tbody>
                  {[...entries].reverse().map((e) => (
                    <tr key={e.id}>
                      <td className="num">{fmtDate(e.captured_at, tz)}</td>
                      <td>
                        {items.filter((i) => i.entry_id === e.id).map((i) => `${i.label} (${(i.severity ?? "not rated").toLowerCase()}${i.onset_text ? `, since ${i.onset_text.toLowerCase()}` : ""})`).join(", ") || "No symptoms"}
                        {e.note && <q>{e.note}</q>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        )}

        {types.includes("doses") && (
          <section className="sheet-sec">
            <h2 className="section-title">Doses</h2>
            <p className="lead">
              {adherence.total
                ? `${adherence.taken + adherence.delayed} of ${adherence.total} taken${adherence.delayed ? ` (${adherence.delayed} late)` : ""}, ${adherence.skipped} skipped, ${adherence.missed} missed, ${adherence.unanswered} not answered.`
                : "No doses in this period."}
            </p>
            {adherence.total > 0 && <DoseCalendar doses={doses} tz={tz} />}
            <p className="tiny" style={{ marginTop: 10 }}>The calendar shows the last five weeks. An unanswered dose is not counted as missed.</p>
          </section>
        )}

        {types.includes("labs") && (
          <section className="sheet-sec">
            <h2 className="section-title">Lab results</h2>
            {reports.length === 0 && <p className="empty">No lab reports with a sample date in this range.</p>}
            {[...reports].reverse().map((r) => (
              <div key={r.id} style={{ marginTop: 12 }}>
                <div className="tiny" style={{ marginBottom: 6 }}>
                  {fmtFullDate(r.sample_date)}, {r.laboratory_name}
                </div>
                <LabTable rows={results.filter((x) => x.report_id === r.id)} />
              </div>
            ))}
            <p className="tiny" style={{ marginTop: 10 }}>
              Only values the patient confirmed. Ranges are the laboratory&apos;s own.
            </p>
          </section>
        )}

        <div className="sheet-preview-note">
          <p className="tiny">
            Generated {generated} from what the patient recorded. A summary, not a diagnosis.
          </p>
          <p className="tiny mono">Digest {digest}</p>
        </div>
        </article>
      </div>
    </main>
  );
}
