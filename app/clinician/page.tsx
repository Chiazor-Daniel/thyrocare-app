import Link from "next/link";
import { requireClinician } from "@/lib/session";
import { db } from "@/lib/db";
import { clinicianTimezone, fmtDate, labTrends } from "@/lib/queries";
import { rangeWord } from "@/lib/timeline-view";
import { isGrantableClinician, type Scope } from "@/lib/access";
import { daysLeftLabel, ensureGrantNotices, unreadForClinician } from "@/lib/care";
import { deliverPending } from "@/lib/notify";
import LiveUpdates from "@/components/LiveUpdates";
import MiniTrend from "@/components/MiniTrend";
import Toast from "@/components/Toast";

type PatientGrantRow = {
  grant_id: number;
  expires_at: string;
  revoked_at: string | null;
  scope_json: string;
  patient_id: number;
  display_name: string;
  condition: "hypo" | "hyper" | null;
};

export default async function ClinicianHome({
  searchParams,
}: {
  searchParams: Promise<{ toast?: string; error?: string }>;
}) {
  const u = await requireClinician();
  const sp = await searchParams;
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
  const canInvite = isGrantableClinician(u.id);
  const tz = clinicianTimezone(u.id);
  const rows = visible
    .map((p) => {
      const since = reviewed.get(p.patient_id) ?? "";
      const fresh = db
        .prepare(
          `SELECT e.id, e.red_flag_level, (SELECT group_concat(lower(i.label), ', ') FROM symptom_items i WHERE i.entry_id = e.id) AS symptoms
           FROM symptom_entries e WHERE e.patient_id = ? AND e.captured_at > ? ORDER BY e.captured_at DESC`
        )
        .all(p.patient_id, since) as { id: number; red_flag_level: string | null; symptoms: string | null }[];
      const labs = scopesOf(p).includes("labs");
      const newLabs = labs
        ? (db.prepare("SELECT count(*) AS n FROM lab_reports WHERE patient_id = ? AND uploaded_at > ?").get(p.patient_id, since) as { n: number }).n
        : 0;
      const trend = labs ? labTrends(p.patient_id).find((t) => t.code === "TSH") : undefined;
      const flagged = fresh.some((e) => e.red_flag_level && e.red_flag_level !== "none");
      return { ...p, since, fresh, newLabs, trend, flagged, labs, unread: unreadForClinician(p.patient_id, u.id), needsReview: !since || fresh.length > 0 || newLabs > 0 };
    })
    // Warning signs first, then anything new, then the quiet ones.
    .sort((a, b) => Number(b.flagged) - Number(a.flagged) || Number(b.needsReview) - Number(a.needsReview) || a.display_name.localeCompare(b.display_name));
  const waiting = rows.filter((r) => r.needsReview).length;

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Patients</h1>
          {rows.length > 0 && <p className="page-sub">{waiting === 0 ? "Nothing new since you last looked." : waiting === 1 ? "1 record has something new." : `${waiting} records have something new.`}</p>}
        </div>
        {rows.length > 0 && <Link className="btn btn--secondary btn--small btn--inline" href="/clinician/invite">Add a patient</Link>}
      </header>
      <div className="wrap">
        <LiveUpdates inline />
        <Toast msg={sp.toast} />
        {sp.error && <div className="toast toast--error" role="alert">{sp.error}</div>}
        {!canInvite && (
          <p className="callout-note">Your clinic administrator still has to verify your registration. Until then you cannot invite patients; records already shared with you stay open.</p>
        )}
        {rows.length === 0 && (
          <div className="blank">
            <h2>No patients yet</h2>
            <p>A patient shares their record with you by choosing your name, or with a one-time code. You see it until the date they set.</p>
            <Link className="btn btn--primary" href="/clinician/invite">Add a patient</Link>
          </div>
        )}
        <ul className="patients">
          {rows.map((p) => {
            const last = p.trend?.points.at(-1);
            const word = last && p.trend ? rangeWord(last.value, p.trend.refLow, p.trend.refHigh) : null;
            // Before a first review nothing is "new since"; it is simply what is there.
            const fresh = p.since ? "new " : "";
            const news = [
              p.fresh.length > 0 && `${p.fresh.length} ${fresh}${p.fresh.length === 1 ? "check-in" : "check-ins"}`,
              p.newLabs > 0 && `${p.newLabs} ${fresh}${p.newLabs === 1 ? "lab report" : "lab reports"}`,
              p.unread > 0 && (p.unread === 1 ? "1 message" : `${p.unread} messages`),
            ].filter(Boolean);
            return (
              <li key={p.grant_id}>
                <Link href={`/clinician/patients/${p.patient_id}`} className={p.needsReview ? "patient patient--new" : "patient"}>
                  <span className="patient-who">
                    <b>{p.display_name}</b>
                    <small>{p.condition === "hyper" ? "Hyperthyroidism" : p.condition === "hypo" ? "Hypothyroidism" : "Condition not recorded"}</small>
                  </span>
                  <span className="patient-news">
                    {p.flagged && <em>Warning signs reported</em>}
                    <b>{news.length ? news.join(", ") : "Nothing new"}</b>
                    <small>{p.fresh[0]?.symptoms ? `Latest: ${p.fresh[0].symptoms}` : p.since ? `Reviewed ${fmtDate(p.since, tz)}` : "Not reviewed yet"}</small>
                  </span>
                  <span className="patient-lab">
                    {last && p.trend ? (
                      <>
                        <MiniTrend code={p.trend.code} values={p.trend.points.map((x) => x.value)} refLow={p.trend.refLow} refHigh={p.trend.refHigh} />
                        <span>
                          <b>TSH {last.valueText}</b>
                          <small className={word && word !== "in range" ? "out" : undefined}>{word ?? p.trend.unit}</small>
                        </span>
                      </>
                    ) : (
                      <small>{p.labs ? "No confirmed TSH" : "Labs not shared"}</small>
                    )}
                  </span>
                  <span className="patient-until"><small>Access</small>{daysLeftLabel(p.expires_at)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </main>
  );
}
