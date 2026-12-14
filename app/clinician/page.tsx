import Link from "next/link";
import {
  cancelShareInvite,
  claimInviteAction,
  createClinicianInvite,
  markAllNotificationsRead,
  signOut,
} from "@/app/actions";
import { requireClinician } from "@/lib/session";
import { db } from "@/lib/db";
import { latestResult } from "@/lib/queries";
import { isGrantableClinician, scopeLabel, type Scope } from "@/lib/access";
import { daysLeftLabel, ensureGrantNotices, openInvites } from "@/lib/care";
import { deliverPending, recentNotifications, unreadNotificationCount } from "@/lib/notify";
import LiveUpdates from "@/components/LiveUpdates";
import InviteCreate from "@/components/InviteCreate";
import InviteClaim from "@/components/InviteClaim";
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
  searchParams: Promise<{ toast?: string; error?: string }>;
}) {
  const u = await requireClinician();
  const sp = await searchParams;
  const profile = db.prepare("SELECT * FROM clinician_profiles WHERE user_id = ?").get(u.id) as ClinicianProfileRow | undefined;
  const patients = db
    .prepare(
      `SELECT g.id AS grant_id, g.expires_at, g.revoked_at, g.scope_json, p.id AS patient_id, p.display_name,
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

  // No scheduler: raise expiry notices when either side next opens a page.
  for (const id of new Set(visible.map((p) => p.patient_id))) ensureGrantNotices(id);
  // Delivery is best-effort; a slow webhook must not hold up the page.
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
  const invites = openInvites(u.id);
  const notices = recentNotifications(u.id, 6);
  const unread = unreadNotificationCount(u.id);
  const canInvite = isGrantableClinician(u.id);

  return (
    <main className="page">
      <header className="topbar topbar--inline-live">
        <span className="brand">ThyroCare</span>
        <div className="topbar-side">
          <LiveUpdates inline />
          <form action={signOut}>
            <button className="btn btn--secondary btn--small" type="submit">
              Sign out
            </button>
          </form>
        </div>
      </header>
      <h1 className="page-title">Hello, {u.display_name.split(" ").slice(0, 2).join(" ")}</h1>
      <p className="page-sub">
        {profile ? `${profile.title ?? "Clinician"} · ${profile.clinic ?? "No clinic"}` : "Clinician"}{" "}
        <span
          className={`pill ${canInvite ? "pill--taken" : "pill--missed"}`}
          title={canInvite && profile?.license_id ? `Registration ${profile.license_id}` : undefined}
        >
          {canInvite ? "Verified" : "Not verified"}
        </span>
      </p>
      <div className="wrap wrap--split">
        <Toast msg={sp.toast} />
        {sp.error && (
          <div className="toast toast--error" role="alert">
            {sp.error}
          </div>
        )}
        {!canInvite && (
          <section className="card attention-card">
            <span className="card-title">Verification needed</span>
            <p className="small">
              A clinic administrator has to verify your registration before patients can grant access or you can invite them. You can still open
              records already shared with you.
            </p>
          </section>
        )}

        <section className="card list-main">
          <span className="card-title">Shared with you</span>
          {visible.length === 0 && (
            <p className="small muted">
              No shared records. Claim a patient&apos;s code, or ask them to invite you from their Shared access page. A record disappears when the
              grant is revoked or expires.
            </p>
          )}
          {visible.map((p) => {
            const scopes = scopesOf(p);
            // Lab values are only visible when the grant includes them.
            const tsh = scopes.includes("labs") ? latestResult(p.patient_id, "TSH") : undefined;
            const lastReviewed = reviewed.get(p.patient_id);
            const latestActivity = activity.get(p.patient_id);
            const needsReview = !lastReviewed || (latestActivity ? latestActivity > lastReviewed : false);
            return (
              <div className="row" key={p.grant_id}>
                <Link className="t" href={`/clinician/patients/${p.patient_id}`} style={{ color: "inherit", textDecoration: "none" }}>
                  <div className="l" style={{ fontSize: 16, fontWeight: 650 }}>
                    {p.display_name}
                  </div>
                  <div className="s">
                    {p.condition === "hyper" ? "Hyperthyroid" : p.condition === "hypo" ? "Hypothyroid" : "Condition not recorded"}
                    {tsh ? ` · TSH ${tsh.value_text} ${tsh.unit}` : ""}
                  </div>
                  <div className="tiny" style={{ marginTop: 4 }}>
                    {scopes.map(scopeLabel).join(" · ")} · {daysLeftLabel(p.expires_at)}
                    {lastReviewed ? ` · reviewed ${shortDate(lastReviewed)}` : ""}
                  </div>
                </Link>
                <span className={`pill ${needsReview ? "pill--info" : "pill--taken"}`}>{needsReview ? "Needs review" : "Reviewed"}</span>
              </div>
            );
          })}
          <p className="tiny" style={{ marginTop: 12 }}>
            Access is checked on every screen and every file. Revoking a grant closes an open record within seconds.
          </p>
        </section>

        <aside className="stack list-aside">
        <details className="card" open={visible.length === 0}>
          <summary className="card-title">Have a code from a patient?</summary>
          <div style={{ marginTop: 10 }}>
            <InviteClaim
              action={claimInviteAction}
              title="Claim a record"
              blurb="The patient sets the scope and expiry."
              cta="Claim the record"
            />
          </div>
        </details>

        {canInvite && (
          <details className="card">
            <summary className="card-title">Invite a patient</summary>
            <div style={{ marginTop: 10 }}>
              <InviteCreate
                action={createClinicianInvite}
                title="One-time code"
                blurb="Give the code to the patient in person or through your usual channel."
                cta="Create a patient code"
              />
            </div>
          </details>
        )}

        {invites.length > 0 && (
          <section className="card">
            <span className="card-title">Your unclaimed codes</span>
            <p className="tiny" style={{ marginBottom: 8 }}>
              Single use, 48 hours. The code itself cannot be shown again.
            </p>
            {invites.map((i) => (
              <div className="row" key={i.id} style={{ alignItems: "center" }}>
                <div className="t">
                  <div className="l">{i.days} day{i.days === 1 ? "" : "s"} of access</div>
                  <div className="s">Valid until {shortDate(i.expires_at)}</div>
                </div>
                <form action={cancelShareInvite}>
                  <input type="hidden" name="inviteId" value={i.id} />
                  <button className="btn btn--secondary btn--small" type="submit">
                    Cancel
                  </button>
                </form>
              </div>
            ))}
          </section>
        )}

        {notices.length > 0 && (
        <section className="card">
          <div className="spread">
            <span className="card-title">Recent updates</span>
            {unread > 0 && (
              <form action={markAllNotificationsRead}>
                <button className="btn btn--secondary btn--small" type="submit">
                  Mark read
                </button>
              </form>
            )}
          </div>
          {notices.map((n) => (
            <div className="row" key={n.id} style={{ alignItems: "flex-start" }}>
              <div className="t">
                <div className="l">
                  {n.title}
                  {!n.read_at && <span className="pill pill--info" style={{ marginLeft: 8 }}>New</span>}
                </div>
                <div className="s">{n.body}</div>
                <div className="tiny">{shortDate(n.created_at)}</div>
              </div>
            </div>
          ))}
        </section>
        )}
        </aside>
      </div>
    </main>
  );
}
