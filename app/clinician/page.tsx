import Link from "next/link";
import { signOut } from "@/app/actions";
import { requireClinician } from "@/lib/session";
import { db } from "@/lib/db";
import { latestResult } from "@/lib/queries";
import LiveUpdates from "@/components/LiveUpdates";
import { scopeLabel, type Scope } from "@/lib/access";
import type { ClinicianProfileRow } from "@/lib/types";

type PatientGrantRow = {
  grant_id: number;
  expires_at: string;
  scope_json: string;
  patient_id: number;
  display_name: string;
  condition: "hypo" | "hyper" | null;
};

export default async function ClinicianHome() {
  const u = await requireClinician();
  const profile = db.prepare("SELECT * FROM clinician_profiles WHERE user_id = ?").get(u.id) as ClinicianProfileRow | undefined;
  const patients = db
    .prepare(
      `SELECT g.id AS grant_id, g.expires_at, g.scope_json, p.id AS patient_id, p.display_name,
              pp.condition
       FROM share_grants g
       JOIN users p ON p.id = g.patient_id
       LEFT JOIN patient_profiles pp ON pp.user_id = p.id
       WHERE g.clinician_id = ? AND g.revoked_at IS NULL AND g.expires_at > ?
       ORDER BY g.id DESC`
    )
    .all(u.id, new Date().toISOString()) as PatientGrantRow[];

  // A record needs the summary scope; labs-only grants would list a patient
  // whose page then refuses. Don't advertise what we can't open.
  const scopesOf = (g: PatientGrantRow): Scope[] => {
    try {
      return JSON.parse(g.scope_json).scope ?? [];
    } catch {
      return [];
    }
  };
  const visible = patients.filter((p) => scopesOf(p).includes("summary"));

  const ids = visible.map((p) => p.patient_id);
  const reviewed = new Map(
    (
      db
        .prepare("SELECT patient_id, MAX(created_at) AS at FROM audit_events WHERE actor_id = ? AND action = 'clinician.reviewed' GROUP BY patient_id")
        .all(u.id) as { patient_id: number; at: string }[]
    ).map((r) => [r.patient_id, r.at])
  );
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

  return (
    <main className="page">
      <header className="topbar topbar--inline-live">
        <span className="brand">ThyroCare</span>
        <div className="topbar-side">
          <LiveUpdates inline />
          <form action={signOut}>
            <button className="icon-btn" type="submit" aria-label="Sign out">
              ↩
            </button>
          </form>
        </div>
      </header>
      <h1 className="page-title">Hello, {u.display_name.split(" ").slice(0, 2).join(" ")}</h1>
      <p className="page-sub">
        {profile ? `${profile.title} · ${profile.clinic}` : "Clinician"}. Only patients who have shared a record with you appear here.
      </p>
      <div className="wrap wrap--grid">
        {visible.length === 0 && (
          <section className="card">
            <span className="card-title">No shared records</span>
            <p className="small muted">
              Patients grant access from their phone. A record appears while the grant is active and disappears when it is revoked or expires.
            </p>
          </section>
        )}
        {visible.map((p) => {
          const scopes = scopesOf(p);
          // Lab values are only visible when the grant includes them.
          const tsh = scopes.includes("labs") ? latestResult(p.patient_id, "TSH") : undefined;
          const lastReviewed = reviewed.get(p.patient_id);
          const latestActivity = activity.get(p.patient_id);
          const needsReview = !lastReviewed || (latestActivity ? latestActivity > lastReviewed : false);
          return (
            <Link key={p.grant_id} className="card card--link" href={`/clinician/patients/${p.patient_id}`}>
              <div className="spread">
                <div>
                  <div className="l" style={{ fontSize: 17, fontWeight: 650 }}>
                    {p.display_name}
                  </div>
                  <div className="s">
                    {p.condition === "hyper" ? "Hyperthyroid" : p.condition === "hypo" ? "Hypothyroid" : "Condition not recorded"}
                    {tsh ? ` · TSH ${tsh.value_text} ${tsh.unit}` : ""}
                  </div>
                </div>
                <span className={`pill ${needsReview ? "pill--info" : "pill--taken"}`}>{needsReview ? "Needs review" : "Reviewed"}</span>
              </div>
              <div className="tiny" style={{ marginTop: 8 }}>
                {scopes.map(scopeLabel).join(" · ")} · until{" "}
                {new Date(p.expires_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                {lastReviewed ? ` · reviewed ${new Date(lastReviewed).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""}
              </div>
            </Link>
          );
        })}
        <p className="tiny" style={{ marginTop: 12 }}>
          Access is checked on every screen and every file. Revoking a grant closes an open record within seconds.
        </p>
      </div>
    </main>
  );
}
