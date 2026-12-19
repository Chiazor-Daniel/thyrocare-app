import Link from "next/link";
import { demoSensorReading } from "@/app/actions";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { fmtDate, getMedication, labTrends, localDateIn, patientTimezone, type Trend } from "@/lib/queries";
import { HEART_RATE, recentReadings } from "@/lib/sensor";
import { STATUS_LABEL } from "@/lib/rules";
import { RED_FLAG_LABEL } from "@/lib/red-flags";
import LabTable from "@/components/LabTable";
import SensorSpark from "@/components/SensorSpark";
import TrendChart from "@/components/TrendChart";
import Toast from "@/components/Toast";
import type { DoseEventRow, LabFileRow, LabReportRow, LabResultRow, ShareGrantRow, SymptomEntryRow, SymptomItemRow } from "@/lib/types";

const TABS = [
  ["medication", "Medication"],
  ["vitals", "Vitals"],
  ["labs", "Labs"],
  ["history", "Care history"],
] as const;

const EVENT_TYPES = [
  ["checkin", "Check-ins"],
  ["dose", "Dose answers"],
  ["lab", "Lab reports"],
  ["share", "Sharing changes"],
] as const;

export default async function Records({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; toast?: string; event?: string; from?: string; to?: string }>;
}) {
  const u = await requirePatient();
  const sp = await searchParams;
  const tab = TABS.some(([k]) => k === sp.tab) ? sp.tab! : "medication";

  const readings = recentReadings(u.id, HEART_RATE, 60);
  const latest = readings[0];
  const spark = [...readings].reverse();

  const med = getMedication(u.id);
  const doses = db
    .prepare("SELECT * FROM dose_events WHERE patient_id = ? ORDER BY scheduled_at DESC LIMIT 14")
    .all(u.id) as DoseEventRow[];
  const tz = patientTimezone(u.id);
  const todayKey = localDateIn(new Date(), tz);
  const todayUnanswered = doses.some(
    (d) => d.response_status === "unanswered" && localDateIn(new Date(d.scheduled_at), tz) === todayKey
  );
  const historyDoses = db
    .prepare("SELECT * FROM dose_events WHERE patient_id = ? ORDER BY scheduled_at DESC LIMIT 200")
    .all(u.id) as DoseEventRow[];

  const reports = db.prepare("SELECT * FROM lab_reports WHERE patient_id = ? ORDER BY sample_date DESC").all(u.id) as LabReportRow[];
  const results = reports.length
    ? (db
        .prepare(`SELECT * FROM lab_results WHERE is_current = 1 AND report_id IN (${reports.map(() => "?").join(",")}) ORDER BY id`)
        .all(...reports.map((r) => r.id)) as LabResultRow[])
    : [];
  const files = reports.length
    ? (db
        .prepare(`SELECT * FROM lab_files WHERE is_original = 1 AND report_id IN (${reports.map(() => "?").join(",")})`)
        .all(...reports.map((r) => r.id)) as LabFileRow[])
    : [];

  const trends = labTrends(u.id);
  const trendByCode = new Map<string, Trend[]>();
  for (const t of trends) trendByCode.set(t.code, [...(trendByCode.get(t.code) ?? []), t]);

  const entries = db
    .prepare("SELECT * FROM symptom_entries WHERE patient_id = ? ORDER BY captured_at DESC LIMIT 200")
    .all(u.id) as SymptomEntryRow[];
  const entryItems = entries.length
    ? (db
        .prepare(`SELECT * FROM symptom_items WHERE entry_id IN (${entries.map(() => "?").join(",")})`)
        .all(...entries.map((e) => e.id)) as SymptomItemRow[])
    : [];
  const grants = db
    .prepare(
      `SELECT g.*, c.display_name AS clinician FROM share_grants g JOIN users c ON c.id = g.clinician_id
       WHERE g.patient_id = ? ORDER BY g.id DESC`
    )
    .all(u.id) as (ShareGrantRow & { clinician: string })[];

  const allHistory: { at: string; type: string; text: string }[] = [
    ...entries.map((e) => ({
      at: e.captured_at,
      type: "checkin",
      text: `Check-in saved: ${entryItems.filter((i) => i.entry_id === e.id).map((i) => `${i.label} (${i.severity})`).join(", ") || "no symptoms"}${
        e.red_flag_level && RED_FLAG_LABEL[e.red_flag_level] ? ` · ${RED_FLAG_LABEL[e.red_flag_level]}` : ""
      }`,
    })),
    ...historyDoses.map((d) => ({
      at: d.scheduled_at,
      type: "dose",
      text: `Dose: ${d.response_status === "unanswered" ? "No response recorded" : (STATUS_LABEL[d.response_status] ?? d.response_status)}`,
    })),
    ...reports.map((r) => ({ at: r.uploaded_at ?? r.sample_date, type: "lab", text: `Lab report uploaded: sample ${fmtDate(r.sample_date)}` })),
    ...grants.flatMap((g) => [
      { at: g.created_at, type: "share", text: `Shared records with ${g.clinician}` },
      ...(g.revoked_at ? [{ at: g.revoked_at, type: "share", text: `Access revoked for ${g.clinician}` }] : []),
    ]),
  ].sort((a, b) => (a.at < b.at ? 1 : -1));

  const event = EVENT_TYPES.some(([k]) => k === sp.event) ? sp.event! : "";
  const isDate = (v?: string) => /^\d{4}-\d{2}-\d{2}$/.test(v ?? "");
  const fromDay = isDate(sp.from) ? sp.from! : "";
  const toDay = isDate(sp.to) ? sp.to! : "";
  const filteringHistory = Boolean(event || fromDay || toDay);
  const history = allHistory
    .filter((h) => {
      const day = h.at.slice(0, 10);
      if (event && h.type !== event) return false;
      if (fromDay && day < fromDay) return false;
      if (toDay && day > toDay) return false;
      return true;
    })
    .slice(0, 100);

  const compiled = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const pendingReports = reports.filter((r) => r.extraction_status !== "confirmed");
  // Urgent guidance sits open only when a recent check-in raised a red flag
  // (entries arrive newest first).
  const recentAlert = entries.slice(0, 10).some((e) => e.red_flag_level && e.red_flag_level !== "none");

  return (
    <main className="page">
      <header className="topbar">
        <div className="brand">ThyroCare</div>
        <span className="tiny who">{u.display_name}</span>
      </header>
      <h1 className="page-title">Records</h1>
      <p className="page-sub">Everything you&apos;ve recorded, ready to show.</p>
      <Toast msg={sp.toast} />

      <div className="wrap wrap--read">
        <div className="sheet-links" style={{ marginBottom: 12 }}>
          <Link className="link" href="/prepare">
            Prepare for a visit →
          </Link>{" "}
          <a className="link" href={`/api/fhir/Bundle?patient=${u.id}`} download={`thyrocare-${u.id}.fhir.json`}>
            Export my data (FHIR) →
          </a>
        </div>
        <article className="sheet">
          <header className="sheet-head">
            <div>
              <div className="name">{u.display_name}</div>
              <div className="kind">Patient record</div>
            </div>
            <div className="date">Compiled {compiled}</div>
          </header>

          {pendingReports.length > 0 && (
            <div className="sheet-pending" role="status">
              <span className="sheet-title">Needs your attention</span>
              {pendingReports.map((r) => (
                <p className="small" key={r.id}>
                  <Link className="link" href={`/records/labs/${r.id}`}>
                    Review lab values from {fmtDate(r.sample_date)} →
                  </Link>
                </p>
              ))}
              <p className="tiny">ThyroCare read these from your upload; only you can confirm them.</p>
            </div>
          )}

          <nav className="sheet-index" aria-label="Record sections">
            {TABS.map(([key, label]) => (
              <Link key={key} href={`/records?tab=${key}`} className="sheet-tab" aria-current={tab === key ? "page" : undefined}>
                {label}
              </Link>
            ))}
          </nav>

          {tab === "medication" && (
            <>
              <section className="sheet-sec">
                <h2 className="sheet-title">Medication</h2>
                {med ? (
                  <>
                    <div className="sheet-headline">
                      <h3 className="sheet-figure">
                        {med.name} · {med.dose_value} {med.dose_unit}
                      </h3>
                      <span className="stamp stamp--muted">Unverified</span>
                    </div>
                    <p className="sheet-note">{med.instructions}</p>
                    <p className="tiny" style={{ marginTop: 8 }}>
                      Source: you entered this. ThyroCare records what you report; it does not verify prescriptions.
                    </p>
                  </>
                ) : (
                  <p className="sheet-empty">No medication recorded yet.</p>
                )}
              </section>

              <section className="sheet-sec">
                <h2 className="sheet-title">Dose log</h2>
                {doses.length === 0 ? (
                  <p className="sheet-empty">No doses logged.</p>
                ) : (
                  <>
                    <p className="sheet-note" style={{ marginTop: 0 }}>
                      Last {doses.length} doses: {doses.filter((d) => d.response_status === "taken").length} taken
                      {doses.some((d) => d.response_status === "unanswered") &&
                        `, ${doses.filter((d) => d.response_status === "unanswered").length} not answered`}
                      .
                    </p>
                    {[doses.slice(0, 7), doses.slice(7)].map((part, i) =>
                      part.length === 0 ? null : (
                        <Fold key={i} open={i === 0} more={part.length}>
                          <table className="data">
                            {i === 0 && (
                              <thead>
                                <tr>
                                  <th>Date</th>
                                  <th>Time</th>
                                  <th>Response</th>
                                </tr>
                              </thead>
                            )}
                            <tbody>
                              {part.map((d) => (
                                <tr key={d.id}>
                                  <td>{fmtDate(d.scheduled_at)}</td>
                                  <td className="num">
                                    {new Date(d.scheduled_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                                  </td>
                                  <td>
                                    <span className={`stamp stamp--${d.response_status}`}>
                                      {STATUS_LABEL[d.response_status] ?? d.response_status}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </Fold>
                      )
                    )}
                  </>
                )}
                {med && todayUnanswered && (
                  <p className="tiny" style={{ marginTop: 10 }}>
                    Missing answers stay &ldquo;No response&rdquo;.{" "}
                    <Link className="link link--inline" href="/thyroid">
                      Answer today&apos;s dose →
                    </Link>
                  </p>
                )}
              </section>
            </>
          )}

          {tab === "vitals" && (
            <>
              <section className="sheet-sec">
                <div className="sheet-headline">
                  <h2 className="sheet-title" style={{ margin: 0 }}>
                    Resting heart rate
                  </h2>
                  <span className="stamp stamp--ok">Sensor</span>
                </div>
                {latest ? (
                  <>
                    <h3 className="sheet-figure">
                      {latest.value} <span className="tiny">bpm</span>
                    </h3>
                    <p className="sheet-note">
                      Latest reading {new Date(latest.recorded_at).toLocaleString("en-GB", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                      {latest.source ? ` · ${latest.source}` : ""}
                    </p>
                    <SensorSpark readings={spark} />
                    <table className="data" style={{ marginTop: 10 }}>
                      <thead>
                        <tr>
                          <th>When</th>
                          <th>Heart rate</th>
                          <th>Source</th>
                        </tr>
                      </thead>
                      <tbody>
                        {readings.slice(0, 10).map((r) => (
                          <tr key={r.id}>
                            <td className="num" style={{ whiteSpace: "nowrap" }}>
                              {new Date(r.recorded_at).toLocaleString("en-GB", {
                                day: "numeric",
                                month: "short",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </td>
                            <td className="num">{r.value} bpm</td>
                            <td>{r.source ?? "device"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                ) : (
                  <p className="sheet-empty">
                    No readings yet. When your device sends a heart rate, it appears here on its own.
                  </p>
                )}
              </section>

              <section className="sheet-sec">
                <h2 className="sheet-title">About these readings</h2>
                <p className="sheet-note">
                  A paired device sends these automatically. New readings are added; old ones are never edited
                  or deleted, so the list stays exactly as your device sent it.
                </p>
                {env.demoMode && (
                  <form action={demoSensorReading} style={{ marginTop: 12 }}>
                    <button className="btn btn--secondary btn--small" type="submit">
                      Send a test reading
                    </button>
                  </form>
                )}
              </section>
            </>
          )}

          {tab === "labs" && (
            <>
              <div className="sheet-actions">
                <p className="tiny">Reports stay separate from trends. Uploading opens a review screen first.</p>
                <Link className="btn btn--secondary btn--small" href="/records/labs/new">Upload report</Link>
              </div>
              {reports.length === 0 && (
                <section className="sheet-sec">
                  <p className="sheet-empty">No lab reports yet. Upload a photo or PDF to get started.</p>
                </section>
              )}

              {reports.map((r) => {
                const rows = results.filter((x) => x.report_id === r.id);
                const file = files.find((f) => f.report_id === r.id);
                const ok = r.extraction_status === "confirmed";
                return (
                  <section className="sheet-sec" key={r.id}>
                    <div className="sheet-headline">
                      <h2 className="sheet-figure">Sample {fmtDate(r.sample_date)}</h2>
                      <span className={`stamp ${ok ? "stamp--ok" : "stamp--warn"}`}>
                        {ok ? "Patient-confirmed" : "Needs review"}
                      </span>
                    </div>
                    <p className="sheet-note">
                      {r.laboratory_name} · Version {r.current_result_version}
                    </p>
                    {!ok && (
                      <p className="tiny" style={{ marginTop: 6 }}>
                        Needs review: ThyroCare read these values from your uploaded report. Only you can confirm them —
                        check each one against the original, then confirm. Until then your clinician sees them as unverified.
                      </p>
                    )}
                    <div className="sheet-links" style={{ marginTop: 10 }}>
                      <Link className="link" href={`/records/labs/${r.id}`}>
                        {ok ? "View results" : "Review extracted values"} →
                      </Link>
                      {file && (
                        <a className="link" href={`/api/lab-files/${file.id}`} target="_blank" rel="noreferrer" style={{ color: "var(--muted)" }}>
                          Original file
                        </a>
                      )}
                    </div>
                    <LabTable rows={rows} />
                  </section>
                );
              })}

              {trendByCode.size > 0 && (
                <section className="sheet-sec">
                  <h2 className="sheet-title">Trends</h2>
                  <p className="tiny">Grouped by test and unit. Only confirmed results are plotted; each chart has a table.</p>
                  {[...trendByCode.entries()].map(([code, groups]) => {
                    const units = [...new Set(groups.map((g) => g.unit))];
                    const all = groups
                      .flatMap((g) => g.points.map((p) => ({ ...p, unit: g.unit })))
                      .sort((a, b) => (a.date < b.date ? -1 : 1));
                    const table = (
                      <table className="data" style={{ marginTop: 8 }}>
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Result</th>
                            <th>Unit</th>
                          </tr>
                        </thead>
                        <tbody>
                          {all.map((p) => (
                            <tr key={`${p.date}-${p.unit}`}>
                              <td>{fmtDate(p.date)}</td>
                              <td className="num">
                                <b>{p.valueText}</b>
                              </td>
                              <td className="num">{p.unit}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    );
                    return (
                      <div key={code} style={{ marginTop: 14 }}>
                        <h3 className="sheet-sub">
                          {code}
                          {units.length === 1 ? ` · ${units[0]}` : ""}
                        </h3>
                        {units.length > 1 ? (
                          <>
                            <p className="tiny">More than one unit reported ({units.join(", ")}). Not plotted together; table only.</p>
                            {table}
                          </>
                        ) : groups[0].points.length < 2 ? (
                          <>
                            <p className="small muted">
                              One confirmed result so far ({groups[0].points[0]?.valueText} {groups[0].unit}). A trend needs at least two.
                            </p>
                            {table}
                          </>
                        ) : (
                          <>
                            <TrendChart code={code} unit={units[0]} points={groups[0].points} refLow={groups[0].refLow} refHigh={groups[0].refHigh} />
                            <details>
                              <summary className="link">View as table</summary>
                              {table}
                            </details>
                          </>
                        )}
                      </div>
                    );
                  })}
                </section>
              )}


            </>
          )}

          {tab === "history" && (
            <section className="sheet-sec">
              <div className="spread">
                <h2 className="sheet-title" style={{ margin: 0 }}>
                  Care history
                </h2>
                {filteringHistory && (
                  <Link className="link" href="/records?tab=history">
                    Clear filters
                  </Link>
                )}
              </div>
              <form method="get" className="form-grid" style={{ marginTop: 10 }}>
                <input type="hidden" name="tab" value="history" />
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 10 }}>
                  <label className="field">
                    <span className="field-label">Event type</span>
                    <select className="input" name="event" defaultValue={event}>
                      <option value="">All events</option>
                      {EVENT_TYPES.map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span className="field-label">From</span>
                    <input className="input" type="date" name="from" defaultValue={fromDay} />
                  </label>
                  <label className="field">
                    <span className="field-label">To</span>
                    <input className="input" type="date" name="to" defaultValue={toDay} />
                  </label>
                </div>
                <button className="btn btn--ghost btn--small" type="submit">
                  Apply filters
                </button>
              </form>
              {history.length === 0 ? (
                <p className="sheet-empty">{filteringHistory ? "No events match these filters." : "Nothing recorded yet."}</p>
              ) : (
                <table className="data" style={{ marginTop: 10 }}>
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Event</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((h, i) => (
                      <tr key={i}>
                        <td className="num" style={{ whiteSpace: "nowrap" }}>
                          {new Date(h.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                        </td>
                        <td>{h.text}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="tiny" style={{ marginTop: 12 }}>
                Built from your check-ins, dose answers, lab uploads and sharing changes.
                {filteringHistory && history.length > 0 ? ` Showing up to 100 matching events.` : ""}
              </p>
            </section>
          )}
          <details className="sheet-safety safety safety--quiet" open={recentAlert}>
            <summary className="sheet-title">When to get help now</summary>
            <p className="small" style={{ marginTop: 6 }}>
              Chest pain, fainting or severe breathlessness: call your local emergency number now.
            </p>
            <p className="small">
              On thiamazole or carbimazole, fever, sore throat or mouth ulcers need a same-day call to your clinician.
            </p>
            <p className="tiny" style={{ marginTop: 8 }}>
              ThyroCare records what you enter. It does not contact anyone for you.
            </p>
          </details>
        </article>
      </div>
    </main>
  );
}

/** First block of rows is always visible; later rows sit behind a "Show N earlier" fold. */
function Fold({ open, more, children }: { open: boolean; more: number; children: React.ReactNode }) {
  if (open) return <div className="dose-part">{children}</div>;
  return (
    <details className="dose-part dose-part--more">
      <summary className="link">Show {more} earlier</summary>
      {children}
    </details>
  );
}
