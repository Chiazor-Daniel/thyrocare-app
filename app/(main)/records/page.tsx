import Link from "next/link";
import { demoSensorReading } from "@/app/actions";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { fmtDate, getMedication, labTrends, localDateIn, patientTimezone } from "@/lib/queries";
import { HEART_RATE, recentReadings } from "@/lib/sensor";
import { adherenceSummary, displayStatus } from "@/lib/rules";
import { fmtClock, fmtFullDate, fmtStamp, when } from "@/lib/when";
import { RED_FLAG_LABEL } from "@/lib/red-flags";
import LabTable from "@/components/LabTable";
import AiAssist from "@/components/AiAssist";
import { explainLabs } from "@/app/ai-actions";
import { aiAvailable } from "@/lib/ai";
import SensorSpark from "@/components/SensorSpark";
import TrendList from "@/components/TrendList";
import DoseCalendar from "@/components/DoseCalendar";
import Toast from "@/components/Toast";
import type { DoseEventRow, LabFileRow, LabReportRow, LabResultRow, ShareGrantRow, SymptomEntryRow, SymptomItemRow } from "@/lib/types";

const TABS = [
  ["labs", "Labs"],
  ["medication", "Medication"],
  ["vitals", "Heart rate"],
  ["history", "Activity"],
] as const;

const DOSE_WORD: Record<string, string> = { taken: "taken", delayed: "taken late", skipped: "skipped", missed: "missed" };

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
  const aiOn = await aiAvailable();
  const sp = await searchParams;
  const tab = TABS.some(([k]) => k === sp.tab) ? sp.tab! : "labs";

  const readings = recentReadings(u.id, HEART_RATE, 60);
  const latest = readings[0];
  const spark = [...readings].reverse();

  const med = getMedication(u.id);
  const doses = db
    .prepare("SELECT * FROM dose_events WHERE patient_id = ? ORDER BY scheduled_at DESC LIMIT 80")
    .all(u.id) as DoseEventRow[];
  const tz = patientTimezone(u.id);
  const now = new Date();
  const month = adherenceSummary(u.id, new Date(now.getTime() - 30 * 864e5).toISOString(), now.toISOString());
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

  const allHistory: { at: string; type: string; text: string; status?: string }[] = [
    ...entries.map((e) => ({
      at: e.captured_at,
      type: "checkin",
      text: `Checked in: ${entryItems.filter((i) => i.entry_id === e.id).map((i) => `${i.label} (${i.severity})`).join(", ") || "no symptoms"}${
        e.red_flag_level && RED_FLAG_LABEL[e.red_flag_level] ? ` · ${RED_FLAG_LABEL[e.red_flag_level]}` : ""
      }`,
    })),
    ...historyDoses.filter((d) => displayStatus(d.response_status, d.scheduled_at, now) !== "scheduled").map((d) => ({
      at: d.scheduled_at,
      type: "dose",
      status: d.response_status,
      text: `Dose ${DOSE_WORD[d.response_status] ?? "not answered"}`,
    })),
    ...reports.map((r) => ({ at: r.uploaded_at ?? r.sample_date, type: "lab", text: `Added lab report, sample ${fmtDate(r.sample_date)}` })),
    ...grants.flatMap((g) => [
      { at: g.created_at, type: "share", text: `Shared your record with ${g.clinician}` },
      ...(g.revoked_at ? [{ at: g.revoked_at, type: "share", text: `Ended ${g.clinician}'s access` }] : []),
    ]),
  ].sort((a, b) => (a.at < b.at ? 1 : -1));

  const event = EVENT_TYPES.some(([k]) => k === sp.event) ? sp.event! : "";
  const isDate = (v?: string) => /^\d{4}-\d{2}-\d{2}$/.test(v ?? "");
  const fromDay = isDate(sp.from) ? sp.from! : "";
  const toDay = isDate(sp.to) ? sp.to! : "";
  const filteringHistory = Boolean(event || fromDay || toDay);
  const history = allHistory
    .filter((h) => {
      const day = localDateIn(new Date(h.at), tz);
      if (event && h.type !== event) return false;
      if (fromDay && day < fromDay) return false;
      if (toDay && day > toDay) return false;
      return true;
    })
    .slice(0, 100);

  const days: { key: string; until?: string; rows: typeof history }[] = [];
  for (const h of history) {
    const key = localDateIn(new Date(h.at), tz);
    const prev = days.at(-1);
    if (prev?.key === key) prev.rows.push(h);
    else days.push({ key, rows: [h] });
  }
  // In the mixed view a run of dose-only days folds into one line, so check-ins and labs are not buried.
  const log = days.reduce<typeof days>((out, d) => {
    const prev = out.at(-1);
    const routine = !event && d.rows.every((r) => r.type === "dose");
    if (routine && prev?.until) {
      prev.key = d.key;
      prev.rows.push(...d.rows);
    } else out.push(routine ? { ...d, until: d.key, rows: [...d.rows] } : d);
    return out;
  }, []);
  const tally = (rows: typeof history) =>
    [["taken", "taken"], ["delayed", "taken late"], ["skipped", "skipped"], ["missed", "missed"], ["unanswered", "not answered"]]
      .map(([k, word]) => [rows.filter((r) => r.status === k).length, word] as const)
      .filter(([n]) => n > 0)
      .map(([n, word]) => `${n} ${word}`)
      .join(", ");
  const eventHref = (key: string) => {
    const q = new URLSearchParams({ tab: "history" });
    if (key) q.set("event", key);
    if (fromDay) q.set("from", fromDay);
    if (toDay) q.set("to", toDay);
    return `/records?${q}`;
  };
  const pendingReports = reports.filter((r) => r.extraction_status !== "confirmed");
  // Urgent guidance sits open only when a recent check-in raised a red flag
  // (entries arrive newest first).
  const recentAlert = entries.slice(0, 10).some((e) => e.red_flag_level && e.red_flag_level !== "none");

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Records</h1>
        </div>
        <div className="page-head-actions">
          <Link className="btn btn--primary btn--small" href="/records/labs/new">Add lab report</Link>
          <a className="btn btn--secondary btn--small" href={`/api/fhir/Bundle?patient=${u.id}`} download={`thyrocare-${u.id}.fhir.json`}>
            Export all data
          </a>
        </div>
      </header>

      <div className="wrap wrap--read">
        <Toast msg={sp.toast} />
        {pendingReports.map((r) => (
          <Link className="callout-row" key={r.id} href={`/records/labs/${r.id}`}>
            <span>
              <b>Check your values from {fmtDate(r.sample_date)}</b>
              They only count as results once you confirm them.
            </span>
          </Link>
        ))}

        <nav className="record-tabs" aria-label="Record sections">
          {TABS.map(([key, label]) => (
            <Link key={key} href={`/records?tab=${key}`} className={tab === key ? "active" : undefined} aria-current={tab === key ? "page" : undefined}>
              {label}
            </Link>
          ))}
        </nav>

        {tab === "labs" && (
          reports.length === 0 ? (
            <div className="blank">
              <h2>No lab results yet</h2>
              <p>Add a photo or PDF of a report, check the values, and your TSH trend starts here.</p>
            </div>
          ) : (
            <>
              <TrendList trends={trends} />
              <section aria-labelledby="reports-heading">
                <h2 id="reports-heading" className="section-title">Reports</h2>
                {reports.map((r, idx) => {
                  const rows = results.filter((x) => x.report_id === r.id);
                  const file = files.find((f) => f.report_id === r.id);
                  const ok = r.extraction_status === "confirmed";
                  return (
                    <details className="month" key={r.id} open={idx === 0 || !ok}>
                      <summary>
                        {fmtFullDate(r.sample_date)} <span>{ok ? r.laboratory_name : "Not confirmed yet"}</span>
                      </summary>
                      <LabTable rows={rows} />
                      <div className="row-actions">
                        {!ok && <Link className="btn btn--primary btn--small" href={`/records/labs/${r.id}`}>Check values</Link>}
                        {ok && aiOn && <AiAssist label="Explain in plain words" action={explainLabs.bind(null, r.id)} />}
                        {ok && <Link className="btn btn--ghost" href={`/records/labs/${r.id}`}>Correct a value</Link>}
                        {file && (
                          <a className="btn btn--ghost" href={`/api/lab-files/${file.id}`} target="_blank" rel="noreferrer">Original file</a>
                        )}
                      </div>
                    </details>
                  );
                })}
              </section>
            </>
          )
        )}

        {tab === "medication" && (
          !med ? (
            <div className="blank">
              <h2>No medication yet</h2>
              <p>Add what you take and when, then answer each dose from Home in one tap.</p>
              <Link className="btn btn--primary btn--small" href="/medications">Add medication</Link>
            </div>
          ) : (
            <>
              <section className="med-card">
                <div>
                  <h2>{med.name} {med.dose_value} {med.dose_unit}</h2>
                  <p>{(JSON.parse(med.times_json) as string[]).join(" and ")}{med.instructions ? ` · ${med.instructions}` : ""}</p>
                  <p className="tiny">{med.verification_status === "verified" ? "Confirmed by your clinician" : "Entered by you, not checked by a clinician"}</p>
                </div>
                <Link className="btn btn--secondary btn--small" href="/medications">Change</Link>
              </section>
              <section aria-labelledby="doses-heading">
                <h2 id="doses-heading" className="section-title">Last five weeks</h2>
                <p className="lead">
                  {month.total
                    ? `${month.taken + month.delayed} of ${month.total} doses taken in 30 days${month.unanswered ? `, ${month.unanswered} not answered` : ""}.`
                    : "Your answers appear here as you give them."}
                </p>
                <DoseCalendar doses={doses} tz={tz} />
              </section>
            </>
          )
        )}

        {tab === "vitals" && (
          <section aria-labelledby="hr-heading">
            {latest ? (
              <>
                <div className="stat-head">
                  <h2 id="hr-heading" className="section-title">Resting heart rate</h2>
                  <p><b>{latest.value}</b> bpm <span>{fmtStamp(latest.recorded_at, tz)}{latest.source ? ` · ${latest.source}` : ""}</span></p>
                </div>
                <SensorSpark readings={spark} tz={tz} />
                <details className="fold">
                  <summary>All readings</summary>
                  <table className="data">
                    <thead><tr><th>When</th><th>Heart rate</th><th>Source</th></tr></thead>
                    <tbody>
                      {readings.map((r) => (
                        <tr key={r.id}>
                          <td className="num">{fmtStamp(r.recorded_at, tz)}</td>
                          <td className="num">{r.value} bpm</td>
                          <td>{r.source ?? "device"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              </>
            ) : (
              <div className="blank">
                <h2 id="hr-heading">No readings yet</h2>
                <p>When your device sends a heart rate, it appears here on its own.</p>
              </div>
            )}
            {env.demoMode && (
              <form action={demoSensorReading} className="row-actions">
                <button className="btn btn--secondary btn--small" type="submit">Send a test reading</button>
              </form>
            )}
          </section>
        )}

        {tab === "history" && (
          <section aria-label="Activity">
            <div className="chips">
              {[["", "Everything"] as const, ...EVENT_TYPES].map(([key, label]) => (
                <Link key={key} href={eventHref(key)} className="chip-btn" aria-current={event === key ? "page" : undefined}>{label}</Link>
              ))}
            </div>
            <details className="fold" open={Boolean(fromDay || toDay)}>
              <summary>{fromDay || toDay ? `${fromDay ? fmtFullDate(fromDay) : "Start"} to ${toDay ? fmtFullDate(toDay) : "today"}` : "Pick dates"}</summary>
              <form method="get" className="date-range">
                <input type="hidden" name="tab" value="history" />
                {event && <input type="hidden" name="event" value={event} />}
                <label className="field"><span className="field-label">From</span><input className="input" type="date" name="from" defaultValue={fromDay} /></label>
                <label className="field"><span className="field-label">To</span><input className="input" type="date" name="to" defaultValue={toDay} /></label>
                <button className="btn btn--secondary btn--small" type="submit">Show</button>
                {filteringHistory && <Link className="btn btn--ghost" href="/records?tab=history">Clear</Link>}
              </form>
            </details>
            {days.length === 0 && (
              <div className="blank"><p>{filteringHistory ? "Nothing matches. Try other dates or Everything." : "What you record shows up here."}</p></div>
            )}
            {log.map((d) => d.until && d.rows.length > 1 ? (
              <div className="log-day log-day--routine" key={d.key}>
                <h3>{fmtDate(d.key)} to {fmtDate(d.until)}</h3>
                <p>{d.rows.length} doses: {tally(d.rows)}</p>
              </div>
            ) : (
              <div className="log-day" key={d.key}>
                <h3>{when(d.key, tz, { weekday: "short", day: "numeric", month: "short" })}</h3>
                <ul>
                  {d.rows.map((h, i) => (
                    <li key={i}><time dateTime={h.at}>{fmtClock(h.at, tz)}</time>{h.text}</li>
                  ))}
                </ul>
              </div>
            ))}
            {history.length === 100 && <p className="tiny">Showing the latest 100. Pick dates to see older entries.</p>}
          </section>
        )}

        {recentAlert && (
          <aside className="help-now" role="note">
            <b>If it is happening now, get help.</b>
            <p>Chest pain, fainting or severe breathlessness: call 112 or your local emergency number. On thiamazole or carbimazole, a fever, sore throat or mouth ulcers need a call to your clinician today.</p>
            <p className="tiny">ThyroCare does not contact anyone for you.</p>
          </aside>
        )}
      </div>
    </main>
  );
}
