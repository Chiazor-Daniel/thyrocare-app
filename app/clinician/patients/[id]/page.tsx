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
  signOut,
} from "@/app/actions";
import { requireClinician } from "@/lib/session";
import { db, audit } from "@/lib/db";
import { activeGrant, canReadPatient, grantScope, scopeLabel } from "@/lib/access";
import { patientOverview, latestResult, fmtDate, getMedication, localDateIn, patientTimezone } from "@/lib/queries";
import { adherenceSummary } from "@/lib/rules";
import { appointmentsForPatient, daysLeftLabel, daysUntil, messagesForClinician, recordGrantView, unreadForClinician, grantRemainingPct } from "@/lib/care";
import { deliverPending } from "@/lib/notify";
import { RED_FLAG_LABEL } from "@/lib/red-flags";
import LabTable from "@/components/LabTable";
import AdherenceRing from "@/components/AdherenceRing";
import Toast from "@/components/Toast";
import LiveUpdates from "@/components/LiveUpdates";
import type { ClinicianNoteRow, LabFileRow, LabReportRow, LabResultRow, UserRow } from "@/lib/types";

export default async function PatientRecord({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ toast?: string; sym?: string; sev?: string; from?: string; to?: string }>;
}) {
  const u = await requireClinician();
  const { id } = await params;
  const sp = await searchParams;
  const patientId = Number(id);
  if (!Number.isInteger(patientId)) notFound();

  // Check access before reading anything about the patient, so a denied URL
  // cannot reveal even a name. Same generic screen for missing and unshared.
  if (!canReadPatient(u.id, patientId, "summary")) {
    return (
      <main className="page">
        <LiveUpdates patientId={patientId} />
        <header className="topbar">
          <Link className="back" href="/clinician">
            ← Patients
          </Link>
          <span className="tiny">{u.display_name}</span>
        </header>
        <h1 className="page-title">Record not shared</h1>
        <div className="wrap">
          <section className="card">
            <span className="card-title">Access denied</span>
            <p className="small muted">
              This patient has not shared a record with you, or the grant was revoked or expired. Nothing about them is shown on this screen.
            </p>
            <p className="tiny" style={{ marginTop: 10 }}>
              This page keeps checking. If access is granted while it is open, the record appears.
            </p>
          </section>
        </div>
      </main>
    );
  }

  const patient = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'patient'").get(patientId) as UserRow | undefined;
  if (!patient) notFound();
  const grant = activeGrant(u.id, patientId)!;
  audit(u.id, patientId, "clinician.record_viewed", "patient_record", patientId);
  // A day-level receipt the patient can see: "your clinician opened this".
  recordGrantView(grant, u.id, localDateIn(new Date(), patientTimezone(patientId)));
  // Delivery is best-effort; a slow webhook must not hold up the record.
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
  const thread = messagesForClinician(patientId, u.id, 30);
  const unreadReplies = unreadForClinician(patientId, u.id);
  const visits = appointmentsForPatient(patientId, 12);
  const daysLeft = daysUntil(grant.expires_at);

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
    .slice(0, filtering ? 12 : 6);
  const itemLabels = [...new Set(overview.entries.flatMap((e) => e.items.map((i) => i.label ?? "")).filter(Boolean))].sort();
  const firstEntryFor = new Map<string, number>();
  for (const e of [...overview.entries].reverse())
    for (const i of e.items) if (i.symptom_code && !firstEntryFor.has(i.symptom_code)) firstEntryFor.set(i.symptom_code, e.id);

  return (
    <main className="page">
      <header className="topbar topbar--inline-live">
        <Link className="back" href="/clinician">
          ← Patients
        </Link>
        <div className="topbar-side">
          <LiveUpdates patientId={patientId} inline />
          <form action={signOut}>
            <button className="btn btn--secondary btn--small" type="submit">
              Sign out
            </button>
          </form>
        </div>
      </header>
      <h1 className="page-title">{patient.display_name}</h1>
      <p className="page-sub">
        Shared by the patient · until {fmtDate(grant.expires_at)} · {scopes.map(scopeLabel).join(" · ")}
      </p>
      <div className="meter meter--page" aria-hidden="true">
        <i style={{ width: `${grantRemainingPct(grant.created_at, grant.expires_at)}%` }} />
      </div>
      <div className="wrap wrap--record">
        <Toast msg={sp.toast} />

        {daysLeft <= 7 && (
          <section className="card attention-card">
            <div className="spread">
              <div>
                <span className="card-title">Access ends soon</span>
                <p className="small">
                  {daysLeftLabel(grant.expires_at)}. Ask the patient to renew if this care relationship is continuing.
                </p>
              </div>
              <form action={requestRenewal}>
                <input type="hidden" name="grantId" value={grant.id} />
                <button className="btn btn--secondary btn--small" type="submit">
                  Request renewal
                </button>
              </form>
            </div>
          </section>
        )}

        <div className="stack rec-col">
        <section className="card">
          <div className="spread">
            <span className="card-title">Overview</span>
            <form action={markReviewed}>
              <input type="hidden" name="patientId" value={patientId} />
              <button className="btn btn--secondary btn--small" type="submit">
                Mark reviewed
              </button>
            </form>
          </div>
          <p className="tiny" style={{ marginTop: 2 }}>
            {reviewed ? `You last marked this record reviewed on ${fmtDate(reviewed.created_at)}.` : "You have not marked this record reviewed yet."}
          </p>
          <div className="row">
            <div className="t">
              <div className="l">Condition</div>
              <div className="s">Recorded by the patient</div>
            </div>
            <span>{overview.profile?.condition === "hyper" ? "Hyperthyroid" : overview.profile?.condition === "hypo" ? "Hypothyroid" : "Not recorded"}</span>
          </div>
          <div className="row">
            <div className="t">
              <div className="l">Medication</div>
              <div className="s">{overview.meds[0]?.instructions ?? "Not recorded"}</div>
            </div>
            <span>{overview.meds[0] ? `${overview.meds[0].name} ${overview.meds[0].dose_value} ${overview.meds[0].dose_unit}` : "—"}</span>
          </div>
          <div className="row">
            <div className="t">
              <div className="l">Latest TSH</div>
              <div className="s">
                {!canSeeLabs
                  ? "Lab results were not included in this grant"
                  : tsh
                    ? `Sample ${fmtDate(tsh.sample_date)} · ref ${tsh.ref_text}`
                    : "No confirmed result"}
              </div>
            </div>
            <span>{canSeeLabs && tsh ? `${tsh.value_text} ${tsh.unit}` : "—"}</span>
          </div>
          <div className="row">
            <div className="t">
              <div className="l">Dose responses, 90 days</div>
              <div className="s">
                {adherence.taken} taken · {adherence.delayed} delayed · {adherence.skipped} skipped · {adherence.missed} missed ·{" "}
                {adherence.unanswered} no response
              </div>
            </div>
            <AdherenceRing rate={adherence.rate} />
          </div>
          <p className="tiny" style={{ marginTop: 8 }}>
            The rate counts explicit answers only. Unanswered doses are not misses.
          </p>
        </section>

        <section className="card">
          <div className="spread">
            <span className="card-title">Check-ins</span>
            {filtering && (
              <Link className="link" href={`/clinician/patients/${patientId}`}>
                Clear filters
              </Link>
            )}
          </div>
          <form method="get" className="form-grid" style={{ marginTop: 8 }}>
            <div className="filter-grid">
              <label className="field">
                <span className="field-label">Symptom</span>
                <select className="input" name="sym" defaultValue={label}>
                  <option value="">All symptoms</option>
                  {itemLabels.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field-label">Severity</span>
                <select className="input" name="sev" defaultValue={severity}>
                  <option value="">Any severity</option>
                  {["Mild", "Moderate", "Severe"].map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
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
            <button className="btn btn--ghost btn--small" type="submit">
              Apply filters
            </button>
          </form>
          {overview.entries.length === 0 && <div className="empty">No check-ins recorded.</div>}
          {overview.entries.length > 0 && shownEntries.length === 0 && <div className="empty">No check-ins match these filters.</div>}
          {shownEntries.map((e) => (
            <div className="row" key={e.id} style={{ alignItems: "flex-start" }}>
              <div className="t">
                <div className="l">{fmtDate(e.captured_at)}</div>
                <div className="s">
                  {e.items.map((i) => (
                    <span key={i.id}>
                      {i.label} ({i.severity}){" "}
                      {i.symptom_code && firstEntryFor.get(i.symptom_code) === e.id && <span className="pill pill--info">New</span>}{" "}
                      {i.trend === "Worse" && <span className="pill pill--missed">Worsening</span>}{" "}
                    </span>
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

        <section className="card">
          <span className="card-title">Lab results</span>
          {!canSeeLabs && <p className="small muted">Lab results were not included in this grant.</p>}
          {canSeeLabs && reports.length === 0 && <div className="empty">No lab results recorded.</div>}
          {reports.map((r) => {
            const rows = results.filter((x) => x.report_id === r.id);
            const unconfirmed = rows.some((x) => !x.confirmed_at);
            return (
              <div key={r.id} style={{ marginTop: 12 }}>
                <div className="tiny" style={{ marginBottom: 6 }}>
                  Sample {fmtDate(r.sample_date)} · {r.laboratory_name} · version {r.current_result_version}
                </div>
                <LabTable rows={rows} />
                {unconfirmed && (
                  <p className="tiny" style={{ marginTop: 6 }}>
                    Extracted values. Not confirmed by the patient yet; do not treat as a result.
                  </p>
                )}
              </div>
            );
          })}
          {!canSeeFiles && canSeeLabs && <p className="tiny" style={{ marginTop: 10 }}>Original files were not included in this grant.</p>}
          {canSeeFiles && files.length === 0 && (
            <p className="tiny" style={{ marginTop: 10 }}>
              No original lab files were uploaded for this record.
            </p>
          )}
          {canSeeFiles &&
            files.map((f) => (
              <div className="row" key={f.id}>
                <div className="t">
                  <div className="l">{f.filename ?? "Uploaded file"}</div>
                  <div className="s">{f.sha256 ? `SHA-256 ${f.sha256.slice(0, 16)}…` : "No digest recorded"}</div>
                </div>
                <a className="link" href={`/api/lab-files/${f.id}`} target="_blank" rel="noreferrer">
                  View original
                </a>
              </div>
            ))}
        </section>

        </div>
        <div className="stack rec-col">
        <section className="card">
          <span className="card-title">Medication schedule</span>
          {!canAmend && <p className="small muted">Medication changes were not included in this grant, so this schedule is read-only.</p>}
          {canAmend && (
            <p className="tiny">
              Amending starts a new schedule version today. Doses the patient already answered stay as recorded, and the change is written to the
              audit trail.
            </p>
          )}
          {canAmend && (
          <form action={amendMedication} className="form-grid" style={{ marginTop: 10 }}>
            <input type="hidden" name="patientId" value={patientId} />
            <div className="field">
              <label htmlFor="med-name">Medicine</label>
              <input id="med-name" className="input" name="name" defaultValue={med?.name ?? ""} maxLength={120} required />
            </div>
            <div className="field">
              <label htmlFor="med-dose">Dose</label>
              <div style={{ display: "flex", gap: 10 }}>
                <input
                  id="med-dose"
                  className="input"
                  name="doseValue"
                  type="number"
                  min="0.001"
                  step="any"
                  defaultValue={med?.dose_value ?? ""}
                  required
                  style={{ flex: 1 }}
                />
                <select className="input" name="doseUnit" defaultValue={med?.dose_unit ?? "mcg"} aria-label="Dose unit" style={{ width: 90 }}>
                  {["mcg", "mg", "g", "ml", "IU"].map((unit) => (
                    <option key={unit} value={unit}>
                      {unit}
                    </option>
                  ))}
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
            <button className="btn btn--primary btn--small" type="submit">
              Save schedule
            </button>
          </form>
          )}
        </section>

        <section className="card">
          <div className="spread">
            <span className="card-title">Messages with the patient</span>
            {unreadReplies > 0 && (
              <form action={markClinicianMessagesRead}>
                <input type="hidden" name="patientId" value={patientId} />
                <button className="btn btn--secondary btn--small" type="submit">
                  Mark {unreadReplies} read
                </button>
              </form>
            )}
          </div>
          <p className="tiny">The patient reads this on Shared access; replies arrive here. The notice never includes the message text.</p>
          <form action={sendPatientMessage} className="stack" style={{ marginTop: 10 }}>
            <input type="hidden" name="patientId" value={patientId} />
            <textarea className="input" name="body" rows={3} maxLength={2000} required aria-label="Message to the patient" placeholder="A short note the patient can read…" />
            <button className="btn btn--primary btn--small" type="submit">
              Send message
            </button>
          </form>
          {thread.map((m) => (
            <div key={m.id} className="row" style={{ alignItems: "flex-start" }}>
              <div className="t">
                <div className="l">
                  {m.sender_role === "patient" ? "Patient" : "You"}
                  {m.sender_role === "patient" && !m.read_at && <span className="pill pill--info" style={{ marginLeft: 8 }}>New</span>}
                </div>
                <div className="s" style={{ whiteSpace: "pre-wrap" }}>
                  {m.body}
                </div>
                <div className="tiny">
                  {fmtDate(m.created_at)} · {m.read_at ? "read" : "not read yet"}
                </div>
              </div>
            </div>
          ))}
        </section>

        <section className="card">
          <span className="card-title">Visits</span>
          {visits.length === 0 && <div className="empty">The patient has not scheduled a visit.</div>}
          {visits.map((a) => (
            <div className="row" key={a.id} style={{ alignItems: "flex-start" }}>
              <div className="t">
                <div className="l">
                  {new Date(a.scheduled_for).toLocaleString("en-GB", {
                    timeZone: patientTimezone(patientId),
                    day: "numeric",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </div>
                <div className="s">
                  {a.status === "completed" ? "Completed" : "Scheduled"}
                  {a.patient_note ? ` · patient: ${a.patient_note}` : ""}
                </div>
                {a.post_visit_note && <div className="s">Note: {a.post_visit_note}</div>}
              </div>
              {a.status === "scheduled" && (a.clinician_id === u.id || a.clinician_id === null) && (
                <form action={completeAppointmentAction} className="stack" style={{ alignItems: "flex-end", minWidth: 220 }}>
                  <input type="hidden" name="appointmentId" value={a.id} />
                  <textarea className="input" name="note" rows={2} maxLength={2000} required aria-label="Post-visit note for the patient" placeholder="Post-visit note for the patient" />
                  <button className="btn btn--secondary btn--small" type="submit">
                    Save visit note
                  </button>
                </form>
              )}
            </div>
          ))}
        </section>

        <section className="card">
          <span className="card-title">Your notes</span>
          <p className="tiny">Notes are private to you; the patient does not see them.</p>
          <form action={saveClinicianNote} className="stack" style={{ marginTop: 10 }}>
            <input type="hidden" name="patientId" value={patientId} />
            <textarea className="input" name="note" rows={3} maxLength={2000} required aria-label="Private note for yourself" placeholder="What to remember before the visit…" />
            <button className="btn btn--primary btn--small" type="submit">
              Save note
            </button>
          </form>
          {notes.map((n) => (
            <div key={n.id} style={{ marginTop: 10 }}>
              {n.created_at && <div className="tiny">{fmtDate(n.created_at)}</div>}
              <p className="small">{n.note}</p>
            </div>
          ))}
        </section>

        </div>
        <p className="tiny">
          Read-only view of patient-entered data. ThyroCare does not verify the values. Access ends at expiry or on revocation.
        </p>
      </div>
    </main>
  );
}
