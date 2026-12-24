import Link from "next/link";
import { notFound } from "next/navigation";
import {
  amendMedication,
  completeAppointmentAction,
  markClinicianMessagesRead,
  markReviewed,
  requestRenewal,
  saveClinicianNote,
  sendPatientMessage,
} from "@/app/actions";
import { requireClinician } from "@/lib/session";
import { db, audit } from "@/lib/db";
import { activeGrant, canReadPatient } from "@/lib/access";
import { patientOverview, clinicianTimezone, labTrends, fmtDate, getMedication, localDateIn, patientTimezone } from "@/lib/queries";
import TrendList from "@/components/TrendList";
import { adherenceSummary } from "@/lib/rules";
import { appointmentsForPatient, daysUntil, messagesForClinician, recordGrantView, unreadForClinician } from "@/lib/care";
import { deliverPending } from "@/lib/notify";
import { RED_FLAG_LABEL } from "@/lib/red-flags";
import Toast from "@/components/Toast";
import AutoSubmit from "@/components/AutoSubmit";
import DoseCalendar from "@/components/DoseCalendar";
import HealthTimeline from "@/components/HealthTimeline";
import LabGrid from "@/components/LabGrid";
import LiveUpdates from "@/components/LiveUpdates";
import MarkRead from "@/components/MarkRead";
import { healthTimeline } from "@/lib/timeline";
import { fmtStamp } from "@/lib/when";
import type { ClinicianNoteRow, LabFileRow, LabReportRow, LabResultRow, UserRow } from "@/lib/types";
import MessageComposer from "@/components/MessageComposer";
import Thread from "@/components/Thread";

const TABS = [
  ["overview", "Overview"],
  ["checkins", "Check-ins"],
  ["labs", "Labs"],
  ["medication", "Medication"],
  ["messages", "Messages"],
  ["visits", "Visits"],
  ["notes", "Notes"],
] as const;
type Tab = (typeof TABS)[number][0];

export default async function PatientRecord({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; toast?: string; error?: string; sym?: string; sev?: string; from?: string; to?: string }>;
}) {
  const u = await requireClinician();
  const { id } = await params;
  const sp = await searchParams;
  const patientId = Number(id);
  if (!Number.isInteger(patientId)) notFound();

  if (!canReadPatient(u.id, patientId, "summary")) {
    return (
      <main className="page">
        <LiveUpdates inline patientId={patientId} />
        <header className="page-head">
          <div>
            <Link className="back" href="/clinician">← Patients</Link>
            <h1 className="page-title">Record not shared</h1>
          </div>
        </header>
        <div className="wrap">
          <div className="blank">
            <p>This patient has not shared their record with you, or access has ended. If they share it while this page is open, it appears here.</p>
            <Link className="btn btn--secondary btn--small" href="/clinician">Back to patients</Link>
          </div>
        </div>
      </main>
    );
  }

  const patient = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'patient'").get(patientId) as UserRow | undefined;
  if (!patient) notFound();
  const grant = activeGrant(u.id, patientId)!;
  audit(u.id, patientId, "clinician.record_viewed", "patient_record", patientId);
  recordGrantView(grant, u.id, localDateIn(new Date(), patientTimezone(patientId)));
  void deliverPending(patientId, 2);

  const overview = patientOverview(patientId);
  const med = getMedication(patientId);
  const medTimes: string[] = med ? (JSON.parse(med.times_json) as string[]) : ["07:00"];
  const now = new Date();
  const adherence = adherenceSummary(patientId, new Date(now.getTime() - 90 * 864e5).toISOString(), now.toISOString());
  const canSeeLabs = canReadPatient(u.id, patientId, "labs");
  const canSeeFiles = canReadPatient(u.id, patientId, "original_files");
  const canAmend = canReadPatient(u.id, patientId, "amend");
  const reports = canSeeLabs
    ? (db.prepare("SELECT * FROM lab_reports WHERE patient_id = ? ORDER BY sample_date DESC").all(patientId) as LabReportRow[])
    : [];
  const results = reports.length
    ? (db
        .prepare(`SELECT * FROM lab_results WHERE is_current = 1 AND report_id IN (${reports.map(() => "?").join(",")}) ORDER BY id`)
        .all(...reports.map((r) => r.id)) as LabResultRow[])
    : [];
  const trends = canSeeLabs ? labTrends(patientId) : [];
  const recentDoses = db
    .prepare("SELECT response_status, scheduled_at FROM dose_events WHERE patient_id = ? ORDER BY scheduled_at DESC LIMIT 80")
    .all(patientId) as { response_status: string; scheduled_at: string }[];
  const files = canSeeFiles
    ? (db
        .prepare(`SELECT f.* FROM lab_files f JOIN lab_reports lr ON lr.id = f.report_id WHERE lr.patient_id = ? AND f.is_original = 1 ORDER BY f.id`)
        .all(patientId) as LabFileRow[])
    : [];
  const notes = db
    .prepare("SELECT * FROM clinician_notes WHERE patient_id = ? AND clinician_id = ? ORDER BY id DESC")
    .all(patientId, u.id) as ClinicianNoteRow[];
  const reviewed = db
    .prepare("SELECT created_at FROM audit_events WHERE actor_id = ? AND patient_id = ? AND action = 'clinician.reviewed' ORDER BY id DESC LIMIT 1")
    .get(u.id, patientId) as { created_at: string } | undefined;
  const thread = messagesForClinician(patientId, u.id, 100);
  const unreadReplies = unreadForClinician(patientId, u.id);
  const visits = appointmentsForPatient(patientId, 24);
  const daysLeft = daysUntil(grant.expires_at);
  const tab: Tab = TABS.some(([key]) => key === sp.tab) ? (sp.tab as Tab) : "overview";

  const severity = ["Mild", "Moderate", "Severe"].includes(sp.sev ?? "") ? sp.sev! : "";
  const label = sp.sym ?? "";
  const isDate = (v?: string) => /^\d{4}-\d{2}-\d{2}$/.test(v ?? "");
  const fromDate = isDate(sp.from) ? sp.from! : "";
  const toDate = isDate(sp.to) ? sp.to! : "";
  const filtering = Boolean(severity || label || fromDate || toDate);
  const dateOf = (e: (typeof overview.entries)[number]) => e.local_date ?? e.captured_at.slice(0, 10);
  const shownEntries = overview.entries
    .filter((e) => {
      const day = dateOf(e);
      if (fromDate && day < fromDate) return false;
      if (toDate && day > toDate) return false;
      if (!severity && !label) return true;
      return e.items.some((i) => (!severity || i.severity === severity) && (!label || i.label === label));
    })
    .slice(0, 100);
  const itemLabels = [...new Set(overview.entries.flatMap((e) => e.items.map((i) => i.label ?? "")).filter(Boolean))].sort();
  const firstEntryFor = new Map<string, number>();
  for (const e of [...overview.entries].reverse())
    for (const i of e.items) if (i.symptom_code && !firstEntryFor.has(i.symptom_code)) firstEntryFor.set(i.symptom_code, e.id);

  const tz = patientTimezone(patientId);
  const clinicTz = clinicianTimezone(u.id);
  const fresh = overview.entries.filter((e) => !reviewed || e.captured_at > reviewed.created_at);

  const tabHref = (key: Tab) => `/clinician/patients/${patientId}?tab=${key}`;

  return (
    <main className="page">
      <LiveUpdates inline patientId={patientId} />
      <header className="page-head">
        <div>
          <Link className="back" href="/clinician">← Patients</Link>
          <h1 className="page-title">{patient.display_name}</h1>
          <p className="page-sub">
            {overview.profile?.condition === "hyper" ? "Hyperthyroidism" : overview.profile?.condition === "hypo" ? "Hypothyroidism" : "Condition not recorded"}
            {med ? `, ${med.name} ${med.dose_value} ${med.dose_unit}` : ""}. Shared until {fmtDate(grant.expires_at, clinicTz)}.
          </p>
        </div>
        <div className="page-head-actions">
          {daysLeft <= 3 && (
            <form action={requestRenewal}>
              <input type="hidden" name="grantId" value={grant.id} />
              <input type="hidden" name="tab" value={tab} />
              <button className="btn btn--secondary btn--small" type="submit">Ask to extend access</button>
            </form>
          )}
          <form action={markReviewed}>
            <input type="hidden" name="patientId" value={patientId} />
            <input type="hidden" name="tab" value={tab} />
            <button className={`btn btn--small ${fresh.length || !reviewed ? "btn--primary" : "btn--secondary"}`} type="submit">Mark as reviewed</button>
          </form>
        </div>
      </header>
      <div className="wrap">
        <Toast msg={sp.toast} />
        {sp.error && <div className="toast toast--error" role="alert">{sp.error}</div>}
        <nav className="record-tabs" aria-label="Patient record sections">
          {TABS.map(([key, name]) => (
            <Link key={key} href={tabHref(key)} className={tab === key ? "active" : undefined} aria-current={tab === key ? "page" : undefined}>
              {name}
              {key === "messages" && unreadReplies > 0 && <span className="nav-count" aria-label={`${unreadReplies} unread`}>{unreadReplies}</span>}
            </Link>
          ))}
        </nav>

        {tab === "overview" && (
          <>
            <section className="since" aria-labelledby="since-heading">
              <h2 id="since-heading" className="section-title">{reviewed ? `Since you reviewed on ${fmtDate(reviewed.created_at, clinicTz)}` : "Latest check-ins"}</h2>
              {fresh.length === 0 ? (
                <p className="lead">{overview.entries.length ? "No new check-ins." : "No check-ins yet."}</p>
              ) : (
                <ul className="since-list">
                  {fresh.slice(0, 4).map((e) => <CheckinRow key={e.id} e={e} tz={tz} firstEntryFor={firstEntryFor} earliest={e.id === overview.entries.at(-1)?.id} />)}
                </ul>
              )}
              {fresh.length > 4 && <Link className="link" href={tabHref("checkins")}>All check-ins</Link>}
            </section>
            <section aria-labelledby="timeline-heading">
              <h2 id="timeline-heading" className="section-title">Labs, symptoms and doses</h2>
              <HealthTimeline data={healthTimeline(patientId, { labs: canSeeLabs })} subject="patient" />
              {!canSeeLabs && <p className="tiny">Lab results are not part of what this patient shared.</p>}
            </section>
          </>
        )}

        {tab === "checkins" && (
          <section aria-label="Check-ins">
            {overview.entries.length === 0 ? (
              <div className="blank"><h2>No check-ins yet</h2><p>They appear here as the patient records them.</p></div>
            ) : (
              <>
                <AutoSubmit className="filters">
                  <input type="hidden" name="tab" value="checkins" />
                  <label className="field">
                    <span className="field-label">Symptom</span>
                    <select className="input" name="sym" defaultValue={label}>
                      <option value="">All symptoms</option>
                      {itemLabels.map((l) => <option key={l} value={l}>{l}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span className="field-label">Severity</span>
                    <select className="input" name="sev" defaultValue={severity}>
                      <option value="">Any</option>
                      {["Mild", "Moderate", "Severe"].map((x) => <option key={x} value={x}>{x}</option>)}
                    </select>
                  </label>
                  <label className="field"><span className="field-label">From</span><input className="input" type="date" name="from" defaultValue={fromDate} /></label>
                  <label className="field"><span className="field-label">To</span><input className="input" type="date" name="to" defaultValue={toDate} /></label>
                  {filtering && <Link className="btn btn--ghost" href={tabHref("checkins")}>Clear</Link>}
                </AutoSubmit>
                {shownEntries.length === 0 && <p className="lead">Nothing matches these filters.</p>}
                <ul className="since-list">
                  {shownEntries.map((e) => <CheckinRow key={e.id} e={e} tz={tz} firstEntryFor={firstEntryFor} earliest={e.id === overview.entries.at(-1)?.id} />)}
                </ul>
              </>
            )}
          </section>
        )}

        {tab === "labs" && (
          !canSeeLabs ? (
            <div className="blank"><h2>Labs are not shared</h2><p>The patient left lab results out. You can ask them in a message.</p></div>
          ) : reports.length === 0 ? (
            <div className="blank"><h2>No lab results yet</h2><p>They appear here once the patient adds a report.</p></div>
          ) : (
            <>
              <TrendList trends={trends} />
              <section aria-labelledby="grid-heading">
                <h2 id="grid-heading" className="section-title">All results</h2>
                <LabGrid reports={reports} results={results} />
                <p className="tiny">Entered and confirmed by the patient, with the laboratory&apos;s own ranges.</p>
              </section>
              {files.length > 0 && (
                <section aria-labelledby="files-heading">
                  <h2 id="files-heading" className="section-title">Original reports</h2>
                  <ul className="plain-list">
                    {files.map((f) => (
                      <li key={f.id}>
                        <span>{f.filename ?? "Uploaded file"}</span>
                        <a className="link link--inline" href={`/api/lab-files/${f.id}`} target="_blank" rel="noreferrer">Open</a>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )
        )}

        {tab === "medication" && (
          <section aria-label="Medication">
            {!med && <div className="blank"><h2>No medication recorded</h2><p>The patient has not added one yet.</p></div>}
            {med && (
              <>
                <div className="med-card">
                  <div>
                    <h2>{med.name} {med.dose_value} {med.dose_unit}</h2>
                    <p>{medTimes.join(" and ")}{med.instructions ? `, ${med.instructions.toLowerCase()}` : ""}</p>
                    {!canAmend && <p className="tiny">Read only. The patient can allow you to change the schedule.</p>}
                  </div>
                </div>
                <h2 className="section-title">Last five weeks</h2>
                <p className="lead">
                  {adherence.total
                    ? `${adherence.taken + adherence.delayed} of ${adherence.total} doses taken in 90 days${adherence.unanswered ? `, ${adherence.unanswered} not answered` : ""}.`
                    : "No doses answered yet."}
                </p>
                <DoseCalendar doses={recentDoses} tz={tz} />
              </>
            )}
            {canAmend && (
              <details className="fold" open={!med}>
              <summary>{med ? "Change the schedule" : "Add a schedule"}</summary>
              <p className="tiny">Starts a new version today. Past answers stay as they are, and the patient can see who changed it.</p>
              <form action={amendMedication} className="form-grid wrap--form" style={{ marginTop: 12 }}>
                <input type="hidden" name="patientId" value={patientId} />
                <div className="field">
                  <label htmlFor="med-name">Medicine</label>
                  <input id="med-name" className="input" name="name" defaultValue={med?.name ?? ""} maxLength={120} required />
                </div>
                <div className="field">
                  <label htmlFor="med-dose">Dose</label>
                  <div style={{ display: "flex", gap: 10 }}>
                    <input id="med-dose" className="input" name="doseValue" type="number" min="0.001" step="any" defaultValue={med?.dose_value ?? ""} required style={{ flex: 1, minWidth: 0 }} />
                    <select className="input" name="doseUnit" defaultValue={med?.dose_unit ?? "mcg"} aria-label="Dose unit" style={{ width: 90 }}>
                      {["mcg", "mg", "g", "ml", "IU"].map((unit) => <option key={unit} value={unit}>{unit}</option>)}
                    </select>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="med-time">Dose times</label>
                  <div className="dose-times">
                    <input id="med-time" className="input" name="times" type="time" defaultValue={medTimes[0] ?? "07:00"} required />
                    <input className="input" name="times" type="time" defaultValue={medTimes[1] ?? ""} aria-label="Second dose time (optional)" />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="med-instructions">Instructions</label>
                  <input id="med-instructions" className="input" name="instructions" defaultValue={med?.instructions ?? ""} maxLength={300} />
                </div>
                <div className="form-actions"><button className="btn btn--primary btn--small" type="submit">Save schedule</button></div>
              </form>
              </details>
            )}
          </section>
        )}

        {tab === "messages" && (
          <section className="sheet conversation" aria-label={`Messages with ${patient.display_name}`}>
            {unreadReplies > 0 && <MarkRead action={markClinicianMessagesRead} name="patientId" value={patientId} />}
            <Thread label={`Conversation with ${patient.display_name}`}>
              {thread.length === 0 && <p className="empty-state small muted">No messages yet.</p>}
              {thread.map((m) => (
                <article key={m.id} className={`message ${m.sender_role === "clinician" ? "outgoing" : "incoming"}`}>
                  <div className="message-meta">
                    <span>{m.sender_role === "patient" ? patient.display_name : "You"}</span>
                    <time dateTime={m.created_at}>{fmtStamp(m.created_at, clinicTz)}</time>
                    {m.sender_role === "patient" && !m.read_at && <span className="pill pill--info">New</span>}
                    {m.sender_role === "clinician" && <span>{m.read_at ? "Seen" : "Sent"}</span>}
                  </div>
                  <p className="message-body">{m.body}</p>
                </article>
              ))}
            </Thread>
            <MessageComposer
              action={sendPatientMessage}
              hidden={{ name: "patientId", value: patientId }}
              id="clinician-message"
              label={`Reply to ${patient.display_name}`}
              placeholder="Write a message…"
              submitLabel="Send"
            />
          </section>
        )}

        {tab === "visits" && (
          <section aria-label="Visits">
            {visits.length === 0 && <div className="blank"><h2>No visits planned</h2><p>When the patient adds one, you see what they want to ask and can leave a note afterwards.</p></div>}
            {visits.map((a) => (
              <div className="row" key={a.id} style={{ alignItems: "flex-start" }}>
                <div className="t">
                  <div className="l">
                    {fmtStamp(a.scheduled_for, clinicTz)}
                  </div>
                  <div className="s">
                    {a.status === "completed" ? "Completed" : "Planned"}{a.clinician ? ` with ${a.clinician}` : ""}
                  </div>
                  {a.patient_note && <p className="visit-ask">{a.patient_note}</p>}
                  {a.post_visit_note && <p className="visit-ask"><b>Your note:</b> {a.post_visit_note}</p>}
                </div>
                {a.status === "scheduled" && (a.clinician_id === u.id || a.clinician_id === null) && (
                  <form action={completeAppointmentAction} className="stack" style={{ alignItems: "flex-end", minWidth: 220 }}>
                    <input type="hidden" name="appointmentId" value={a.id} />
                    <textarea className="input" name="note" rows={2} maxLength={2000} required aria-label="Post-visit note for the patient" placeholder="Post-visit note for the patient" />
                    <button className="btn btn--secondary btn--small" type="submit">Save visit note</button>
                  </form>
                )}
              </div>
            ))}
          </section>
        )}

        {tab === "notes" && (
          <section aria-label="Notes">
            <p className="lead">Only you can read these.</p>
            <form action={saveClinicianNote} className="stack">
              <input type="hidden" name="patientId" value={patientId} />
              <textarea className="input" name="note" rows={3} maxLength={2000} required aria-label="Private note for yourself" placeholder="What to remember before the visit…" />
              <div className="form-actions"><button className="btn btn--primary btn--small" type="submit">Save note</button></div>
            </form>
            {notes.map((n) => (
              <div key={n.id} className="note-entry">
                {n.created_at && <div className="tiny">{fmtDate(n.created_at)}</div>}
                <p className="small">{n.note}</p>
              </div>
            ))}
          </section>
        )}

      </div>
    </main>
  );
}

type Entry = ReturnType<typeof patientOverview>["entries"][number];

/** One check-in as a clinician scans it: when, what, how strong, and whether it is new or getting worse. */
function CheckinRow({ e, tz, firstEntryFor, earliest }: { e: Entry; tz: string; firstEntryFor: Map<string, number>; earliest: boolean }) {
  return (
    <li>
      <time dateTime={e.captured_at}>{fmtDate(e.captured_at, tz)}</time>
      <div>
        {e.red_flag_level && RED_FLAG_LABEL[e.red_flag_level] && <span className={`j-flag j-flag--${e.red_flag_level}`}>{RED_FLAG_LABEL[e.red_flag_level]}</span>}
        <p>
          {e.items.length === 0 && "No symptoms"}
          {e.items.map((i, n) => (
            <span key={i.id}>
              {n > 0 && ", "}
              <b>{i.label}</b> {i.severity?.toLowerCase()}
              {!earliest && i.symptom_code && firstEntryFor.get(i.symptom_code) === e.id && <em> first time</em>}
              {i.trend === "Worse" && <em> getting worse</em>}
            </span>
          ))}
        </p>
        {e.context_text && <p className="muted">{e.context_text}</p>}
        {e.note && <q>{e.note}</q>}
      </div>
    </li>
  );
}
