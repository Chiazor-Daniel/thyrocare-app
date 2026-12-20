import Link from "next/link";
import crypto from "node:crypto";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import { fmtDate, fmtTime, getMedication, patientTimezone } from "@/lib/queries";
import { appointmentForPatient } from "@/lib/care";
import { adherenceSummary, STATUS_LABEL } from "@/lib/rules";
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

  return (
    <main className="page">
      <header className="topbar no-print">
        <Link className="back" href="/prepare">
          ← Prepare
        </Link>
        <span className="tiny">Preview</span>
      </header>
      <h1 className="page-title">Visit summary</h1>
      <p className="page-sub">
        {u.display_name} · {profile?.condition === "hyper" ? "Hyperthyroid" : profile?.condition === "hypo" ? "Hypothyroid" : "Condition not recorded"}
        {med ? ` · ${med.name} ${med.dose_value} ${med.dose_unit}` : ""} · last {days} days · generated {generated}
      </p>
      {appointment && (
        <p className="page-sub">
          For the visit on{" "}
          <b>
            {new Date(appointment.scheduled_for).toLocaleString("en-GB", {
              timeZone: tz,
              weekday: "long",
              day: "numeric",
              month: "long",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </b>
          {appointment.clinician ? ` with ${appointment.clinician}` : ""}.
        </p>
      )}

      <div className="wrap wrap--read">
        <div className="stack stack--row no-print">
          <PrintButton />
          <a className="btn btn--secondary" href={`/api/report?days=${days}`}>Download PDF</a>
          <Link className="btn btn--secondary" href="/care/access/new">
            Share with a clinician
          </Link>
        </div>

        {await aiAvailable() && <AiAssist label="Write a short summary" action={summariseVisit.bind(null, days)} />}

        <article className="sheet preview-sheet">
        {med && (
          <section className="sheet-sec">
            <h2 className="section-title">Medication schedule</h2>
            <div className="row">
              <div className="t">
                <div className="l">
                  {med.name} · {med.dose_value} {med.dose_unit}
                </div>
                <div className="s">
                  {(JSON.parse(med.times_json) as string[]).map(fmtTime).join(" and ")}
                  {med.instructions ? ` · ${med.instructions}` : ""}
                </div>
              </div>
            </div>
            <p className="tiny" style={{ marginTop: 8 }}>
              Source: {med.source ?? "patient entry"}
              {med.verification_status === "verified" ? " · clinician-verified" : " · not verified by a clinician"}.
            </p>
          </section>
        )}

        {types.includes("symptoms") && (
          <section className="sheet-sec">
            <h2 className="section-title">Symptoms</h2>
            {entries.length === 0 ? (
              <p className="empty">No check-ins in this range.</p>
            ) : (
              entries.map((e) => (
                <div key={e.id} style={{ marginTop: 12 }}>
                  <div className="tiny">
                    {fmtDate(e.captured_at)} · {e.source}
                  </div>
                  {items
                    .filter((i) => i.entry_id === e.id)
                    .map((i) => (
                      <div className="row" key={i.id}>
                        <div className="t">
                          <div className="l">{i.label}</div>
                          {(i.onset_text || i.duration_text) && (
                            <div className="s">
                              {i.onset_text ? `Onset: ${i.onset_text}` : ""}
                              {i.onset_text && i.duration_text ? " · " : ""}
                              {i.duration_text ? `Duration: ${i.duration_text}` : ""}
                            </div>
                          )}
                        </div>
                        <span className="pill pill--info">{i.severity}</span>
                      </div>
                    ))}
                  {e.note && <p className="tiny" style={{ marginTop: 4 }}>“{e.note}”</p>}
                </div>
              ))
            )}
          </section>
        )}

        {types.includes("doses") && (
          <section className="sheet-sec">
            <h2 className="section-title">Medication responses</h2>
            <p className="tiny" style={{ marginTop: 4 }}>
              {adherence.taken} taken · {adherence.delayed} delayed · {adherence.skipped} skipped · {adherence.missed} missed ·{" "}
              {adherence.unanswered} no response recorded
            </p>
            <p className="tiny">Adherence uses explicit answers only. No response is never counted as missed.</p>
            <div style={{ marginTop: 10 }}>
              <table className="data">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Time</th>
                    <th>Response</th>
                  </tr>
                </thead>
                <tbody>
                  {doses.map((d) => (
                    <tr key={d.id}>
                      <td>{fmtDate(d.scheduled_at)}</td>
                      <td className="num">{new Date(d.scheduled_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</td>
                      <td>{STATUS_LABEL[d.response_status]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {types.includes("labs") && (
          <section className="sheet-sec">
            <h2 className="section-title">Lab results</h2>
            {reports.length === 0 && <p className="empty">No lab reports with a sample date in this range.</p>}
            {reports.map((r) => (
              <div key={r.id} style={{ marginTop: 12 }}>
                <div className="tiny" style={{ marginBottom: 6 }}>
                  Sample {fmtDate(r.sample_date)} · {r.laboratory_name} · version {r.current_result_version}
                </div>
                <LabTable rows={results.filter((x) => x.report_id === r.id)} />
              </div>
            ))}
            <p className="tiny" style={{ marginTop: 10 }}>
              Only results the patient has confirmed are included. Extracted values awaiting review are left out.
            </p>
          </section>
        )}

        <div className="sheet-preview-note">
          <p className="tiny">
            Generated from records the patient entered. Not a diagnosis; it does not confirm adherence or lab accuracy.
          </p>
          <p className="tiny mono">Content digest {digest} · the same selection of records produces the same digest.</p>
        </div>
        </article>
      </div>
    </main>
  );
}
