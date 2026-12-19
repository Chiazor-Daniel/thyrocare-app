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
import { activeGrant, canReadPatient, grantScope, scopeLabel } from "@/lib/access";
import { patientOverview, latestResult, labTrends, fmtDate, getMedication, localDateIn, patientTimezone } from "@/lib/queries";
import TrendList from "@/components/TrendList";
import DoseStrip from "@/components/DoseStrip";
import { adherenceSummary } from "@/lib/rules";
import { appointmentsForPatient, daysLeftLabel, daysUntil, messagesForClinician, recordGrantView, unreadForClinician, grantRemainingPct } from "@/lib/care";
import { deliverPending } from "@/lib/notify";
import { RED_FLAG_LABEL } from "@/lib/red-flags";
import LabTable from "@/components/LabTable";
import AdherenceRing from "@/components/AdherenceRing";
import Toast from "@/components/Toast";
import ClinicianHeader from "@/components/ClinicianHeader";
import type { ClinicianNoteRow, LabFileRow, LabReportRow, LabResultRow, UserRow } from "@/lib/types";
import Thread from "@/components/Thread";

const TABS = [
  ["overview", "Overview"],
  ["checkins", "Check-ins"],
  ["labs", "Labs"],
  ["medication", "Medication"],
  ["messages", "Messages"],
  ["visits", "Visits"],
  ["notes", "Private notes"],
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
        <ClinicianHeader user={u} patientId={patientId} />
        <h1 className="page-title">Record not shared</h1>
        <div className="wrap wrap--read">
          <section className="sheet">
            <span className="card-title">Access denied</span>
            <p className="small muted">
              This patient has not shared a record with you, or the grant was revoked or expired. Nothing about them is shown on this screen.
            </p>
            <p className="tiny" style={{ marginTop: 10 }}>This page keeps checking. If access is granted while it is open, the record appears.</p>
            <Link className="btn btn--secondary btn--small" href="/clinician" style={{ marginTop: 14 }}>Back to worklist</Link>
          </section>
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

  const scopes = grantScope(grant);
  const overview = patientOverview(patientId);
  const med = getMedication(patientId);
  const medTimes: string[] = med ? (JSON.parse(med.times_json) as string[]) : ["07:00"];
  const now = new Date();
  const adherence = adherenceSummary(patientId, new Date(now.getTime() - 90 * 864e5).toISOString(), now.toISOString());
  const canSeeLabs = canReadPatient(u.id, patientId, "labs");
  const canSeeFiles = canReadPatient(u.id, patientId, "original_files");
  const canAmend = canReadPatient(u.id, patientId, "amend");
  const tsh = canSeeLabs ? latestResult(patientId, "TSH") : undefined;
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
    .prepare("SELECT response_status, scheduled_at FROM dose_events WHERE patient_id = ? ORDER BY scheduled_at DESC LIMIT 14")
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
    .slice(0, filtering ? 12 : tab === "checkins" ? 100 : 3);
  const itemLabels = [...new Set(overview.entries.flatMap((e) => e.items.map((i) => i.label ?? "")).filter(Boolean))].sort();
  const firstEntryFor = new Map<string, number>();
  for (const e of [...overview.entries].reverse())
    for (const i of e.items) if (i.symptom_code && !firstEntryFor.has(i.symptom_code)) firstEntryFor.set(i.symptom_code, e.id);

  const tabHref = (key: Tab) => `/clinician/patients/${patientId}?tab=${key}`;

  return (
    <main className="page">
      <ClinicianHeader user={u} patientId={patientId} />
      <header className="record-head">
        <div className="record-head-main">
          <Link className="back" href="/clinician">← Worklist</Link>
          <h1 className="page-title">{patient.display_name}</h1>
          <p className="page-sub">
            Shared by the patient · until {fmtDate(grant.expires_at)} · {scopes.map(scopeLabel).join(" · ")}
          </p>
          <div className="meter" aria-hidden="true"><i style={{ width: `${grantRemainingPct(grant.created_at, grant.expires_at)}%` }} /></div>
          <p className="tiny">
            {reviewed ? `You last marked this record reviewed on ${fmtDate(reviewed.created_at)}.` : "You have not marked this record reviewed yet."}
          </p>
        </div>
        <div className="record-head-actions">
          <form action={markReviewed}>
            <input type="hidden" name="patientId" value={patientId} />
            <input type="hidden" name="tab" value={tab} />
            <button className="btn btn--secondary btn--small" type="submit">Mark reviewed</button>
          </form>
          {daysLeft <= 7 && (
            <form action={requestRenewal}>
              <input type="hidden" name="grantId" value={grant.id} />
              <input type="hidden" name="tab" value={tab} />
              <button className="btn btn--primary btn--small" type="submit">Request renewal · {daysLeftLabel(grant.expires_at)}</button>
            </form>
          )}
        </div>
      </header>
      <div className="wrap wrap--wide">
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
          <article className="sheet overview-sheet">
          <div className="overview-grid">
            <section aria-labelledby="snapshot-heading">
              <h2 id="snapshot-heading" className="section-title">Snapshot</h2>
              <div className="row">
                <div className="t"><div className="l">Condition</div><div className="s">Recorded by the patient</div></div>
                <span>{overview.profile?.condition === "hyper" ? "Hyperthyroid" : overview.profile?.condition === "hypo" ? "Hypothyroid" : "Not recorded"}</span>
              </div>
              <div className="row">
                <div className="t"><div className="l">Medication</div><div className="s">{overview.meds[0]?.instructions ?? "Not recorded"}</div></div>
                <span>{overview.meds[0] ? `${overview.meds[0].name} ${overview.meds[0].dose_value} ${overview.meds[0].dose_unit}` : "—"}</span>
              </div>
              <div className="row">
                <div className="t">
                  <div className="l">Latest TSH</div>
                  <div className="s">
                    {!canSeeLabs ? "Lab results were not included in this grant" : tsh ? `Sample ${fmtDate(tsh.sample_date)} · ref ${tsh.ref_text}` : "No confirmed result"}
                  </div>
                </div>
                <span>{canSeeLabs && tsh ? `${tsh.value_text} ${tsh.unit}` : "—"}</span>
              </div>
              <div className="row">
                <div className="t">
                  <div className="l">Dose responses, 90 days</div>
                  <div className="s">{adherence.taken} taken · {adherence.delayed} delayed · {adherence.skipped} skipped · {adherence.missed} missed · {adherence.unanswered} no response</div>
                </div>
                <AdherenceRing rate={adherence.rate} />
              </div>
              <DoseStrip doses={recentDoses} />
              <p className="tiny">The rate counts explicit answers only. Unanswered doses are not misses.</p>
            </section>

            <section aria-labelledby="recent-checkins-heading">
              <div className="section-head">
                <div>
                  <h2 id="recent-checkins-heading" className="section-title">Recent check-ins</h2>
                  <p className="tiny">Newest first. Filter and view the full history in Check-ins.</p>
                </div>
                <Link className="link" href={tabHref("checkins")}>View all →</Link>
              </div>
              {overview.entries.length === 0 && <p className="empty-state small muted">No check-ins recorded.</p>}
              {shownEntries.map((e) => (
                <div className="row" key={e.id} style={{ alignItems: "flex-start" }}>
                  <div className="t">
                    <div className="l">{fmtDate(e.captured_at)}</div>
                    <div className="s">
                      {e.items.map((i) => (
                        <span key={i.id}>{i.label} ({i.severity}) {i.symptom_code && firstEntryFor.get(i.symptom_code) === e.id && <span className="pill pill--info">New</span>} {i.trend === "Worse" && <span className="pill pill--missed">Worsening</span>} </span>
                      ))}
                      {e.items.length === 0 && "No symptoms selected"}
                    </div>
                    {e.note && <div className="s">“{e.note}”</div>}
                  </div>
                  {e.red_flag_level && RED_FLAG_LABEL[e.red_flag_level] && (
                    <span className={`j-flag j-flag--${e.red_flag_level}`}>{RED_FLAG_LABEL[e.red_flag_level]}</span>
                  )}
                </div>
              ))}
            </section>
          </div>
          </article>
        )}

        {tab === "checkins" && (
          <section className="sheet" aria-labelledby="checkins-heading">
            <div className="section-head">
              <div>
                <h2 id="checkins-heading" className="section-title">Check-ins</h2>
                <p className="tiny">Filter by symptom, severity or date range.</p>
              </div>
              {filtering && <Link className="link" href={tabHref("checkins")}>Clear filters</Link>}
            </div>
            <form method="get" className="form-grid" style={{ marginTop: 6 }}>
              <input type="hidden" name="tab" value="checkins" />
              <div className="filter-grid">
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
                    <option value="">Any severity</option>
                    {["Mild", "Moderate", "Severe"].map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">From</span>
                  <input className="input" type="date" name="from" defaultValue={fromDate} />
                </label>
                <label className="field">
                  <span className="field-label">To</span>
                  <input className="input" type="date" name="to" defaultValue={toDate} />
                </label>
              </div>
              <div className="form-actions"><button className="btn btn--secondary btn--small" type="submit">Apply filters</button></div>
            </form>
            {overview.entries.length === 0 && <div className="empty-state small muted">No check-ins recorded.</div>}
            {overview.entries.length > 0 && shownEntries.length === 0 && <div className="empty-state small muted">No check-ins match these filters.</div>}
            {shownEntries.map((e) => (
              <div className="row" key={e.id} style={{ alignItems: "flex-start" }}>
                <div className="t">
                  <div className="l">{fmtDate(e.captured_at)}</div>
                  <div className="s">
                    {e.items.map((i) => (
                      <span key={i.id}>{i.label} ({i.severity}) {i.symptom_code && firstEntryFor.get(i.symptom_code) === e.id && <span className="pill pill--info">New</span>} {i.trend === "Worse" && <span className="pill pill--missed">Worsening</span>} </span>
                    ))}
                    {e.items.length === 0 && "No symptoms selected"}
                  </div>
                  {e.context_text && <div className="s">{e.context_text}</div>}
                  {e.note && <div className="s">“{e.note}”</div>}
                </div>
                {e.red_flag_level && RED_FLAG_LABEL[e.red_flag_level] && (
                  <span className={`j-flag j-flag--${e.red_flag_level}`}>{RED_FLAG_LABEL[e.red_flag_level]}</span>
                )}
              </div>
            ))}
            {filtering && shownEntries.length > 0 && <p className="tiny">Showing up to 12 matching check-ins.</p>}
          </section>
        )}

        {tab === "labs" && (
          <section className="sheet" aria-labelledby="labs-heading">
            <h2 id="labs-heading" className="section-title">Lab results</h2>
            {!canSeeLabs && <p className="small muted">Lab results were not included in this grant.</p>}
            {canSeeLabs && reports.length === 0 && <div className="empty-state small muted">No lab results recorded.</div>}
            {canSeeLabs && <TrendList trends={trends} title="Trends over time" />}
            {reports.map((r) => {
              const rows = results.filter((x) => x.report_id === r.id);
              const unconfirmed = rows.some((x) => !x.confirmed_at);
              return (
                <div key={r.id} className="lab-block">
                  <div className="tiny" style={{ marginBottom: 6 }}>Sample {fmtDate(r.sample_date)} · {r.laboratory_name} · version {r.current_result_version}</div>
                  <LabTable rows={rows} />
                  {unconfirmed && <p className="tiny" style={{ marginTop: 6 }}>Extracted values. Not confirmed by the patient yet; do not treat as a result.</p>}
                </div>
              );
            })}
            {!canSeeFiles && canSeeLabs && <p className="tiny" style={{ marginTop: 10 }}>Original files were not included in this grant.</p>}
            {canSeeFiles && files.length === 0 && <p className="tiny" style={{ marginTop: 10 }}>No original lab files were uploaded for this record.</p>}
            {canSeeFiles && files.map((f) => (
              <div className="row" key={f.id}>
                <div className="t">
                  <div className="l">{f.filename ?? "Uploaded file"}</div>
                  <div className="s">{f.sha256 ? `SHA-256 ${f.sha256.slice(0, 16)}…` : "No digest recorded"}</div>
                </div>
                <a className="link" href={`/api/lab-files/${f.id}`} target="_blank" rel="noreferrer">View original</a>
              </div>
            ))}
          </section>
        )}

        {tab === "medication" && (
          <section className="sheet" aria-labelledby="medication-heading">
            <h2 id="medication-heading" className="section-title">Medication schedule</h2>
            {!canAmend && <p className="small muted">Medication changes were not included in this grant, so this schedule is read-only.</p>}
            {canAmend && <p className="tiny">Amending starts a new schedule version today. Doses the patient already answered stay as recorded, and the change is written to the audit trail.</p>}
            {!med && <p className="empty-state small muted">No medication recorded.</p>}
            {med && !canAmend && (
              <div className="row" style={{ marginTop: 10 }}>
                <div className="t">
                  <div className="l">{med.name} · {med.dose_value} {med.dose_unit}</div>
                  <div className="s">{med.instructions || "No instructions recorded"} · {medTimes.map((t) => t).join(" and ")}</div>
                </div>
              </div>
            )}
            {canAmend && (
              <form action={amendMedication} className="form-grid" style={{ marginTop: 12 }}>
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
            )}
          </section>
        )}

        {tab === "messages" && (
          <section className="sheet conversation" aria-labelledby="messages-heading">
            <div className="section-head">
              <div>
                <h2 id="messages-heading" className="section-title">Messages with the patient</h2>
                <p className="tiny">The patient reads this in Messages; replies arrive here. Notices never include the message text.</p>
              </div>
              {unreadReplies > 0 && (
                <form action={markClinicianMessagesRead}>
                  <input type="hidden" name="patientId" value={patientId} />
                  <button className="btn btn--secondary btn--small" type="submit">Mark {unreadReplies} read</button>
                </form>
              )}
            </div>
            <Thread label={`Conversation with ${patient.display_name}`}>
              {thread.length === 0 && <p className="empty-state small muted">No messages yet. Start the conversation below.</p>}
              {thread.map((m) => (
                <article key={m.id} className={`message ${m.sender_role === "clinician" ? "outgoing" : "incoming"}`}>
                  <div className="message-meta">
                    <span>{m.sender_role === "patient" ? patient.display_name : "You"}</span>
                    <time dateTime={m.created_at}>{fmtDate(m.created_at)}</time>
                    {m.sender_role === "patient" && !m.read_at && <span className="pill pill--info">New</span>}
                    <span>{m.read_at ? "read" : "not read yet"}</span>
                  </div>
                  <p className="message-body">{m.body}</p>
                </article>
              ))}
            </Thread>
            <form action={sendPatientMessage} className="form-grid reply-form">
              <input type="hidden" name="patientId" value={patientId} />
              <div className="field">
                <label htmlFor="clinician-message">Reply to {patient.display_name}</label>
                <textarea id="clinician-message" className="input" name="body" rows={2} maxLength={2000} required placeholder="A short note the patient can read…" />
                <span className="form-help">This sends a message to the patient. Private clinical notes belong in Private notes.</span>
              </div>
              <div className="form-actions"><button className="btn btn--primary btn--small" type="submit">Send message</button></div>
            </form>
          </section>
        )}

        {tab === "visits" && (
          <section className="sheet" aria-labelledby="visits-heading">
            <h2 id="visits-heading" className="section-title">Visits</h2>
            {visits.length === 0 && <div className="empty-state small muted">The patient has not scheduled a visit.</div>}
            {visits.map((a) => (
              <div className="row" key={a.id} style={{ alignItems: "flex-start" }}>
                <div className="t">
                  <div className="l">
                    {new Date(a.scheduled_for).toLocaleString("en-GB", { timeZone: patientTimezone(patientId), day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                  </div>
                  <div className="s">
                    {a.status === "completed" ? "Completed" : "Scheduled"} · {a.clinician ?? "No clinician"}{a.patient_note ? ` · patient: ${a.patient_note}` : ""}
                  </div>
                  {a.post_visit_note && <div className="s">Note: {a.post_visit_note}</div>}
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
          <section className="sheet" aria-labelledby="notes-heading">
            <h2 id="notes-heading" className="section-title">Private notes</h2>
            <p className="tiny">Only you see these notes; they are not part of the patient record view.</p>
            <form action={saveClinicianNote} className="stack" style={{ marginTop: 10 }}>
              <input type="hidden" name="patientId" value={patientId} />
              <textarea className="input" name="note" rows={3} maxLength={2000} required aria-label="Private note for yourself" placeholder="What to remember before the visit…" />
              <div className="form-actions"><button className="btn btn--primary btn--small" type="submit">Save note</button></div>
            </form>
            {notes.length === 0 && <p className="empty-state small muted">No private notes yet.</p>}
            {notes.map((n) => (
              <div key={n.id} className="note-entry">
                {n.created_at && <div className="tiny">{fmtDate(n.created_at)}</div>}
                <p className="small">{n.note}</p>
              </div>
            ))}
          </section>
        )}

        <p className="tiny page-footnote">Read-only view of patient-entered data unless an amend scope is shown. ThyroCare does not verify values. Access ends at expiry or on revocation.</p>
      </div>
    </main>
  );
}
