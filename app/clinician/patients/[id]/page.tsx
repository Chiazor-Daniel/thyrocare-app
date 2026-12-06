import Link from "next/link";
import { notFound } from "next/navigation";
import { markReviewed, saveClinicianNote, signOut } from "@/app/actions";
import { requireClinician } from "@/lib/session";
import { db, audit } from "@/lib/db";
import { activeGrant, canReadPatient, grantScope } from "@/lib/access";
import { patientOverview, latestResult, fmtDate } from "@/lib/queries";
import { adherenceSummary } from "@/lib/rules";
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
  searchParams: Promise<{ toast?: string }>;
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
  const scopes = grantScope(grant);
  const overview = patientOverview(patientId);
  const tsh = latestResult(patientId, "TSH");
  const now = new Date();
  const adherence = adherenceSummary(patientId, new Date(now.getTime() - 90 * 864e5).toISOString(), now.toISOString());
  const canSeeLabs = canReadPatient(u.id, patientId, "labs");
  const canSeeFiles = canReadPatient(u.id, patientId, "original_files");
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

  return (
    <main className="page">
      <LiveUpdates patientId={patientId} />
      <header className="topbar">
        <Link className="back" href="/clinician">
          ← Patients
        </Link>
        <form action={signOut}>
          <button className="icon-btn" type="submit" aria-label="Sign out">
            ↩
          </button>
        </form>
      </header>
      <h1 className="page-title">{patient.display_name}</h1>
      <p className="page-sub">
        Shared by the patient · until {fmtDate(grant.expires_at)} · {scopes.map((s) => (s === "summary" ? "Summary" : s === "labs" ? "Labs" : "Original files")).join(" · ")}
      </p>
      <div className="wrap wrap--record">
        <Toast msg={sp.toast} />

        <section className="card">
          <div className="spread">
            <span className="card-title">Overview</span>
            <form action={markReviewed}>
              <input type="hidden" name="patientId" value={patientId} />
              <button className="btn btn--small" type="submit">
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
              <div className="s">{tsh ? `Sample ${fmtDate(tsh.sample_date)} · ref ${tsh.ref_text}` : "No confirmed result"}</div>
            </div>
            <span>{tsh ? `${tsh.value_text} ${tsh.unit}` : "—"}</span>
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
          <span className="card-title">Recent check-ins</span>
          {overview.entries.length === 0 && <div className="empty">No check-ins recorded.</div>}
          {overview.entries.slice(0, 6).map((e) => (
            <div className="row" key={e.id} style={{ alignItems: "flex-start" }}>
              <div className="t">
                <div className="l">{fmtDate(e.captured_at)}</div>
                <div className="s">{e.items.map((i) => `${i.label} (${i.severity})`).join(" · ") || "No symptoms selected"}</div>
                {e.context_text && <div className="s">{e.context_text}</div>}
                {e.note && <div className="s">“{e.note}”</div>}
              </div>
              {e.red_flag_level && RED_FLAG_LABEL[e.red_flag_level] && (
                <span className={`j-flag j-flag--${e.red_flag_level}`}>{RED_FLAG_LABEL[e.red_flag_level]}</span>
              )}
            </div>
          ))}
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

        <section className="card">
          <span className="card-title">Your notes</span>
          <p className="tiny">Notes are private to you; the patient does not see them.</p>
          <form action={saveClinicianNote} className="stack" style={{ marginTop: 10 }}>
            <input type="hidden" name="patientId" value={patientId} />
            <textarea className="input" name="note" rows={3} maxLength={2000} required placeholder="What to remember before the visit…" />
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

        <p className="tiny">
          Read-only view of patient-entered data. ThyroCare does not verify the values. Access ends at expiry or on revocation.
        </p>
      </div>
    </main>
  );
}
