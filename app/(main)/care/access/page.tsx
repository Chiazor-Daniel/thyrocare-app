import Link from "next/link";
import {
  cancelShareInvite,
  renewGrant,
  revokeGrant,
  setGrantRoleAction,
} from "@/app/actions";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import type { Scope } from "@/lib/access";
import {
  daysLeftLabel,
  daysUntil,
  ensureGrantNotices,
  grantStatus,
  grantRemainingPct,
  openInvites,
  unreadMessages,
  viewsForPatient,
} from "@/lib/care";
import { deliverPending, grantNoticeFor, unreadNonMessageNotificationCount } from "@/lib/notify";
import Toast from "@/components/Toast";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import CareNav from "@/components/CareNav";
import type { ShareGrantRow } from "@/lib/types";

type GrantRow = ShareGrantRow & { clinician: string; title: string | null; clinic_name: string | null };

const SCOPE_NAMES: Record<string, string> = {
  summary: "Summary",
  labs: "Lab results",
  original_files: "Original lab files",
  amend: "Medication changes",
};

const ROLE_LABEL: Record<string, string> = {
  primary: "Primary clinician",
  specialist: "Specialist",
  other: "Care team",
  clinician: "Clinician",
};

const scopeText = (g: { scope_json: string }) => {
  try {
    const s = JSON.parse(g.scope_json).scope as Scope[];
    return s.map((x) => SCOPE_NAMES[x] ?? x).join(" · ");
  } catch {
    return "Summary";
  }
};

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const deliveryText = (status: string) =>
  status === "sent" ? "sent" : status === "failed" ? "failed" : status === "pending" ? "queued" : "in-app only";

export default async function CareAccess({ searchParams }: { searchParams: Promise<{ toast?: string; error?: string }> }) {
  const u = await requirePatient();
  const sp = await searchParams;
  ensureGrantNotices(u.id);
  void deliverPending(u.id);

  const grants = db
    .prepare(
      `SELECT g.*, c.display_name AS clinician, cp.title AS title, cl.name AS clinic_name
       FROM share_grants g
       JOIN users c ON c.id = g.clinician_id
       LEFT JOIN clinician_profiles cp ON cp.user_id = g.clinician_id
       LEFT JOIN clinics cl ON cl.id = cp.clinic_id
       WHERE g.patient_id = ? ORDER BY g.id DESC`
    )
    .all(u.id) as GrantRow[];
  const active = grants.filter((g) => grantStatus(g) === "active");
  const past = grants.filter((g) => grantStatus(g) !== "active");
  const invites = openInvites(u.id);
  const views = viewsForPatient(u.id, 20);
  const messagesUnread = unreadMessages(u.id);
  const updatesUnread = unreadNonMessageNotificationCount(u.id);

  return (
    <main className="page">
      <header className="topbar">
        <Link className="back" href="/thyroid">← Thyroid</Link>
        <span className="tiny">Care</span>
      </header>
      <h1 className="page-title">Shared access</h1>
      <p className="page-sub">Choose who can open your record, what they can see, and for how long. You stay in control.</p>
      <div className="wrap wrap--read">
        <CareNav messages={messagesUnread} updates={updatesUnread} />
        <Toast msg={sp.toast} />
        {sp.error && <div className="toast toast--error" role="alert">{sp.error}</div>}

        <article className="sheet access-sheet" id="care-team">
          <header className="sheet-head access-sheet-head">
            <div>
              <h2 className="section-title">Access to your record</h2>
              <p className="tiny">Only the people listed here can open your record, within the scope and dates shown.</p>
            </div>
            <Link className="btn btn--primary btn--small" href="/care/access/new">
              {active.length ? "Share access" : "Share your record"}
            </Link>
          </header>

          <section className="sheet-sec" aria-labelledby="active-access-heading">
            <div className="section-head">
              <div>
                <h2 id="active-access-heading" className="section-title">Active access</h2>
                <p className="tiny">People who can currently open your shared record.</p>
              </div>
              <span className="count-badge">{active.length}</span>
            </div>

            {active.length === 0 ? (
              <div className="empty-state">
                <p>No one can open your record right now.</p>
                <Link className="btn btn--secondary btn--small" href="/care/access/new">Share access</Link>
              </div>
            ) : (
              active.map((g) => {
                const grantViews = views.filter((v) => v.grant_id === g.id);
                const expiringSoon = daysUntil(g.expires_at) <= 3;
                return (
                  <div className="grant" key={g.id} id={`grant-${g.id}`}>
                    <div className="grant-main">
                      <div className="grant-title">
                        <h3>{g.clinician}</h3>
                        {g.clinic_name && <span className="muted"> · {g.clinic_name}</span>}
                      </div>
                      <p className="small">{ROLE_LABEL[g.role ?? "clinician"] ?? "Clinician"} · {scopeText(g)}</p>
                      <p className={expiringSoon ? "tiny grant-expiring" : "tiny"}>
                        {daysLeftLabel(g.expires_at)} · until {shortDate(g.expires_at)}{expiringSoon ? " · renew below" : ""}
                      </p>
                      <div className="meter" aria-hidden="true"><i style={{ width: `${grantRemainingPct(g.created_at, g.expires_at)}%` }} /></div>
                      {grantViews.length > 0 && <p className="tiny">Last opened {shortDate(grantViews[0].viewed_at)}</p>}
                      <details className="manage" open={expiringSoon || undefined}>
                        <summary className="link">Change role or renew</summary>
                        <form action={setGrantRoleAction} className="inline-form">
                          <input type="hidden" name="grantId" value={g.id} />
                          <select className="input" name="role" defaultValue={g.role ?? "clinician"} aria-label="Care-team role">
                            <option value="primary">Primary clinician</option>
                            <option value="specialist">Specialist</option>
                            <option value="other">Care team</option>
                            <option value="clinician">Clinician</option>
                          </select>
                          <button className="btn btn--secondary btn--small" type="submit">Save role</button>
                        </form>
                        <form action={renewGrant} className="inline-form">
                          <input type="hidden" name="grantId" value={g.id} />
                          <select className="input" name="days" defaultValue="7" aria-label="Renewal length">
                            <option value="7">+7 days</option>
                            <option value="30">+30 days</option>
                            <option value="90">+90 days</option>
                          </select>
                          <button className="btn btn--secondary btn--small" type="submit">Renew</button>
                        </form>
                      </details>
                    </div>
                    <div className="grant-side">
                      <span className="pill pill--live">Active</span>
                      <ConfirmSubmit
                        action={revokeGrant}
                        fields={{ grantId: g.id }}
                        title={`End ${g.clinician}'s access?`}
                        body="They lose the record at once and are notified. A file they already downloaded cannot be recalled."
                        confirm="End access"
                        trigger="End access"
                        className="btn btn--danger btn--small"
                      />
                    </div>
                  </div>
                );
              })
            )}
            {active.length > 0 && (
              <p className="tiny sheet-note">Ending access stops future access immediately. An open record becomes unavailable and the clinician is notified.</p>
            )}
            {past.length > 0 && (
              <details className="past-grants">
                <summary>Past access ({past.length})</summary>
                <div className="past-grants-list">
                  {past.map((g) => {
                    const status = grantStatus(g);
                    const receipt = grantNoticeFor(u.id, g.id);
                    return (
                      <div className="past-grant" key={g.id}>
                        <div><b>{g.clinician}</b>{g.clinic_name ? <span> · {g.clinic_name}</span> : null}</div>
                        <div className="tiny">{scopeText(g)}</div>
                        <div className="tiny">
                          {status === "revoked"
                            ? `Ended ${shortDate(g.revoked_at as string)}${g.end_reason === "replaced" ? " (replaced)" : ""}${
                                receipt ? ` · notice ${deliveryText(receipt.delivery_status)}` : ""
                              }`
                            : `Expired ${shortDate(g.expires_at)}`}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </details>
            )}
          </section>

          {invites.length > 0 && (
            <section className="sheet-sec" aria-labelledby="codes-heading">
              <div className="section-head">
                <div>
                  <h2 id="codes-heading" className="section-title">Codes you created</h2>
                  <p className="tiny">Single use, valid for 48 hours. The code itself cannot be shown again.</p>
                </div>
              </div>
              {invites.map((i) => (
                <div className="row" key={i.id}>
                  <div className="t">
                    <div className="l">{scopeText(i)}</div>
                    <div className="s">{i.days} day{i.days === 1 ? "" : "s"} of access · valid until {shortDate(i.expires_at)}</div>
                  </div>
                  <form action={cancelShareInvite}>
                    <input type="hidden" name="inviteId" value={i.id} />
                    <button className="btn btn--secondary btn--small" type="submit">Cancel</button>
                  </form>
                </div>
              ))}
            </section>
          )}

          {views.length > 0 && (
            <section className="sheet-sec" id="views" aria-labelledby="views-heading">
              <details className="sheet-disclosure">
                <summary>
                  <span>
                    <b id="views-heading" className="section-title">Who has looked</b>
                    <small className="tiny">A receipt is recorded each day a clinician opens your shared record.</small>
                  </span>
                  <span className="count-badge">{views.length}</span>
                </summary>
                <div className="sheet-disclosure-body">
                  {views.map((v) => (
                    <div className="row" key={`${v.grant_id}-${v.viewed_day}`}>
                      <div className="t">
                        <div className="l">{v.clinician}</div>
                        <div className="s">{shortDate(v.viewed_at)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </details>
            </section>
          )}
        </article>

        <p className="small muted page-footnote">
          Need to contact your clinician? <Link className="link link--inline" href="/care/messages">Open Messages</Link>.
          System activity and access notices live in <Link className="link link--inline" href="/care/updates">Updates</Link>.
        </p>
      </div>
    </main>
  );
}
