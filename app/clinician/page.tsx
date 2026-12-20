import Link from "next/link";
import { requireClinician } from "@/lib/session";
import { db } from "@/lib/db";
import { latestResult } from "@/lib/queries";
import { isGrantableClinician, scopeLabel, type Scope } from "@/lib/access";
import { daysLeftLabel, ensureGrantNotices } from "@/lib/care";
import { deliverPending } from "@/lib/notify";
import ClinicianHeader from "@/components/ClinicianHeader";
import Toast from "@/components/Toast";
import type { ClinicianProfileRow } from "@/lib/types";

type PatientGrantRow = {
  grant_id: number;
  expires_at: string;
  revoked_at: string | null;
  scope_json: string;
  patient_id: number;
  display_name: string;
  condition: "hypo" | "hyper" | null;
};

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export default async function ClinicianHome({
  searchParams,
}: {
  searchParams: Promise<{ toast?: string; error?: string; filter?: string }>;
}) {
  const u = await requireClinician();
  const sp = await searchParams;
  const profile = db.prepare("SELECT * FROM clinician_profiles WHERE user_id = ?").get(u.id) as ClinicianProfileRow | undefined;
  const patients = db
    .prepare(
      `SELECT g.id AS grant_id, g.expires_at, g.revoked_at, g.scope_json, p.id AS patient_id, p.display_name, pp.condition
       FROM share_grants g
       JOIN users p ON p.id = g.patient_id
       LEFT JOIN patient_profiles pp ON pp.user_id = p.id
       WHERE g.clinician_id = ? AND g.revoked_at IS NULL AND g.expires_at > ?
       ORDER BY g.id DESC`
    )
    .all(u.id, new Date().toISOString()) as PatientGrantRow[];

  const scopesOf = (g: PatientGrantRow): Scope[] => {
    try {
      return JSON.parse(g.scope_json).scope ?? [];
    } catch {
      return [];
    }
  };
  const visible = patients.filter((p) => scopesOf(p).includes("summary"));

  for (const id of new Set(visible.map((p) => p.patient_id))) ensureGrantNotices(id);
  void deliverPending(u.id);

  const reviewed = new Map(
    (
      db
        .prepare("SELECT patient_id, MAX(created_at) AS at FROM audit_events WHERE actor_id = ? AND action = 'clinician.reviewed' GROUP BY patient_id")
        .all(u.id) as { patient_id: number; at: string }[]
    ).map((r) => [r.patient_id, r.at])
  );
  const ids = visible.map((p) => p.patient_id);
  const activity = new Map(
    (ids.length
      ? (db
          .prepare(
            `SELECT patient_id, MAX(at) AS at FROM (
               SELECT patient_id, captured_at AS at FROM symptom_entries
               UNION ALL SELECT patient_id, recorded_at FROM dose_events
               UNION ALL SELECT patient_id, uploaded_at AS at FROM lab_reports
             ) WHERE patient_id IN (${ids.map(() => "?").join(",")}) GROUP BY patient_id`
          )
          .all(...ids) as { patient_id: number; at: string }[])
      : []
    ).map((r) => [r.patient_id, r.at])
  );
  const canInvite = isGrantableClinician(u.id);
  const rows = visible
    .map((p) => {
      const scopes = scopesOf(p);
      const tsh = scopes.includes("labs") ? latestResult(p.patient_id, "TSH") : undefined;
      const lastReviewed = reviewed.get(p.patient_id);
      const latestActivity = activity.get(p.patient_id);
      const needsReview = !lastReviewed || (latestActivity ? latestActivity > lastReviewed : false);
      return { ...p, scopes, tsh, lastReviewed, latestActivity, needsReview };
    })
    .sort((a, b) => {
      if (a.needsReview !== b.needsReview) return a.needsReview ? -1 : 1;
      return (b.latestActivity ?? "").localeCompare(a.latestActivity ?? "");
    });
  const needsReviewCount = rows.filter((r) => r.needsReview).length;
  const onlyReview = sp.filter === "review";
  const shown = onlyReview ? rows.filter((r) => r.needsReview) : rows;

  return (
    <main className="page">
      <ClinicianHeader user={u} />
      <h1 className="page-title">Worklist</h1>
      <p className="page-sub">
        {profile ? `${profile.title ?? "Clinician"} · ${profile.clinic ?? "No clinic"}` : "Clinician"} ·{" "}
        <span className={`pill ${canInvite ? "pill--taken" : "pill--missed"}`} title={canInvite && profile?.license_id ? `Registration ${profile.license_id}` : undefined}>
          {canInvite ? "Verified" : "Not verified"}
        </span>
      </p>
      <div className="wrap wrap--wide">
        <Toast msg={sp.toast} />
        {sp.error && <div className="toast toast--error" role="alert">{sp.error}</div>}
        <div className="list-toolbar">
          <div className="filter-tabs" role="navigation" aria-label="Worklist filter">
            <Link href="/clinician" className={!onlyReview ? "active" : undefined} aria-current={!onlyReview ? "page" : undefined}>
              All records <span className="tab-count">{rows.length}</span>
            </Link>
            <Link href="/clinician?filter=review" className={onlyReview ? "active" : undefined} aria-current={onlyReview ? "page" : undefined}>
              Needs review <span className="tab-count">{needsReviewCount}</span>
            </Link>
          </div>
          {shown.length > 0 && <Link className="btn btn--primary btn--small" href="/clinician/invite">Invite or claim a record</Link>}
        </div>

        <section className="sheet worklist" aria-labelledby="worklist-heading">
          {!canInvite && (
            <div className="sheet-pending" role="status">
              <span className="sheet-title">Verification needed</span>
              <p className="small">A clinic administrator must verify your registration before you can invite patients. Records already shared with you remain available.</p>
            </div>
          )}
          {shown.length > 0 && <div className="worklist-head">
            <span>Patient</span>
            <span>Record context</span>
            <span>Access</span>
            <span>Review</span>
          </div>}
          {shown.length === 0 && (
            <div className="empty-state">
              <h2 id="worklist-heading" className="section-title">
                {onlyReview ? "Nothing waiting for review" : "No shared records yet"}
              </h2>
              <p className="small muted">
                {onlyReview
                  ? "You have reviewed every shared record with recent activity."
                  : "Ask a patient for a code, or create a code for them from Invite / claim."}
              </p>
              {onlyReview ? (
                <Link className="btn btn--secondary btn--small" href="/clinician">Show all records</Link>
              ) : (
                <Link className="btn btn--primary btn--small" href="/clinician/invite">Invite or claim a record</Link>
              )}
            </div>
          )}
          {shown.map((p) => (
            <Link key={p.grant_id} href={`/clinician/patients/${p.patient_id}`} className="worklist-row">
              <span className="worklist-patient">
                <strong>{p.display_name}</strong>
                <small>{p.condition === "hyper" ? "Hyperthyroid" : p.condition === "hypo" ? "Hypothyroid" : "Condition not recorded"}</small>
              </span>
              <span className="worklist-context">
                {p.tsh ? `TSH ${p.tsh.value_text} ${p.tsh.unit} · sample ${shortDate(p.tsh.sample_date)}` : p.scopes.includes("labs") ? "No confirmed TSH" : "Labs not shared"}
                <small>{p.scopes.map(scopeLabel).join(" · ")}</small>
              </span>
              <span className="worklist-access">
                {daysLeftLabel(p.expires_at)}
                <small>{p.lastReviewed ? `Reviewed ${shortDate(p.lastReviewed)}` : "Not reviewed yet"}</small>
              </span>
              <span className={`pill ${p.needsReview ? "pill--info" : "pill--taken"}`}>
                {p.needsReview ? "Needs review" : "Reviewed"}
              </span>
              <span className="worklist-arrow" aria-hidden="true">→</span>
            </Link>
          ))}
        </section>
        <p className="tiny page-footnote">Access is checked on every screen and file. Opening a record is logged for the patient; revoked or expired grants disappear from this list.</p>
      </div>
    </main>
  );
}
