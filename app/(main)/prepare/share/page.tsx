import Link from "next/link";
import {
  cancelShareInvite,
  claimInviteAction,
  createPatientInvite,
  grantShare,
  markAllNotificationsRead,
  markPatientMessagesRead,
  renewGrant,
  replyToClinicianAction,
  revokeGrant,
  setGrantRoleAction,
} from "@/app/actions";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import { grantableClinicians, type Scope } from "@/lib/access";
import {
  daysLeftLabel,
  daysUntil,
  ensureGrantNotices,
  grantStatus,
  messagesForPatient,
  openInvites,
  unreadMessages,
  viewsForPatient,
  grantRemainingPct,
} from "@/lib/care";
import { deliverPending, grantNoticeFor, recentNotifications, unreadNotificationCount } from "@/lib/notify";
import { env } from "@/lib/env";
import Toast from "@/components/Toast";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import InviteCreate from "@/components/InviteCreate";
import InviteClaim from "@/components/InviteClaim";
import type { ShareGrantRow } from "@/lib/types";

type GrantRow = ShareGrantRow & { clinician: string; title: string | null; clinic_name: string | null };

const SCOPE_NAMES: Record<string, string> = {
  summary: "Summary",
  labs: "Lab results",
  original_files: "Original lab files",
  amend: "Medication changes",
};

const scopeText = (g: { scope_json: string }) => {
  try {
    const s = JSON.parse(g.scope_json).scope as Scope[];
    return s.map((x) => SCOPE_NAMES[x] ?? x).join(" · ");
  } catch {
    return "Summary";
  }
};

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

const ROLE_LABEL: Record<string, string> = {
  primary: "Primary clinician",
  specialist: "Specialist",
  other: "Care team",
  clinician: "Clinician",
};

const deliveryText = (status: string) =>
  status === "sent" ? "sent" : status === "failed" ? "failed" : status === "pending" ? "queued" : "in-app only";

const deliveryChannel = () =>
  env.resendApiKey && env.notifyFrom
    ? "Email delivery is connected."
    : env.notifyWebhookUrl
      ? "Webhook delivery is connected."
      : "These notices appear here in the app. Email delivery is not switched on for this installation.";

export default async function Share({
  searchParams,
}: {
  searchParams: Promise<{ toast?: string; error?: string }>;
}) {
  const u = await requirePatient();
  const sp = await searchParams;

  ensureGrantNotices(u.id);
  // Delivery is best-effort; a slow provider must not hold up the page.
  void deliverPending(u.id);

  const clinicians = grantableClinicians();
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
  const hasTeam = active.length > 0;
  const expiring = active.filter((g) => daysUntil(g.expires_at) <= 3);
  const invites = openInvites(u.id);
  const inbox = messagesForPatient(u.id, 8);
  const unread = unreadMessages(u.id);
  const views = viewsForPatient(u.id, 8);
  const notices = recentNotifications(u.id, 6);
  const unreadNotices = unreadNotificationCount(u.id);

  return (
    <main className="page">
      <header className="topbar">
        <Link className="back" href="/prepare">
          ← Prepare
        </Link>
        <span className="tiny">Sharing</span>
      </header>
      <h1 className="page-title">Shared access</h1>
      <p className="page-sub">
        {hasTeam
          ? "Your care team, what each person can see, and when access ends."
          : "Invite your clinician with a one-time code, or grant directly. You choose the scope and the expiry."}
      </p>
      <div className="wrap wrap--read">
        <Toast msg={sp.toast} />
        {sp.error && (
          <div className="toast toast--error" role="alert">
            {sp.error}
          </div>
        )}

        {expiring.length > 0 && (
          <section className="card attention-card" aria-label="Access expiring">
            <span className="card-title">Expiring soon</span>
            {expiring.map((g) => (
              <p key={g.id} className="small">
                <b>{g.clinician}</b> · {daysLeftLabel(g.expires_at)} ·{" "}
                <a className="link" href="#care-team">
                  renew below
                </a>
              </p>
            ))}
          </section>
        )}

        {grants.length > 0 && (
          <section className="card" id="care-team">
            <span className="card-title">Care team</span>
            {active.length === 0 && (
              <p className="small muted">No one currently has access. Add a clinician below when you want to share.</p>
            )}
            {active.map((g) => {
              const grantViews = views.filter((v) => v.grant_id === g.id);
              return (
                <div className="row" key={g.id} style={{ alignItems: "flex-start" }}>
                  <div className="t">
                    <div className="l">
                      {g.clinician}
                      {g.clinic_name ? <span className="small muted"> · {g.clinic_name}</span> : null}
                    </div>
                    <div className="s">
                      {ROLE_LABEL[g.role ?? "clinician"] ?? "Clinician"} · {scopeText(g)}
                    </div>
                    <div className="s">
                      {daysLeftLabel(g.expires_at)} · until {shortDate(g.expires_at)}
                    </div>
                    <div className="meter" aria-hidden="true">
                      <i style={{ width: `${grantRemainingPct(g.created_at, g.expires_at)}%` }} />
                    </div>
                    {grantViews.length > 0 && <div className="s">Last opened {shortDate(grantViews[0].viewed_at)}</div>}
                    <details className="manage">
                      <summary className="link">Change role or renew</summary>
                      <form action={setGrantRoleAction} className="inline-form">
                        <input type="hidden" name="grantId" value={g.id} />
                        <select
                          className="input"
                          name="role"
                          defaultValue={g.role ?? "clinician"}
                          aria-label="Care-team role"
                        >
                          <option value="primary">Primary clinician</option>
                          <option value="specialist">Specialist</option>
                          <option value="other">Care team</option>
                          <option value="clinician">Clinician</option>
                        </select>
                        <button className="btn btn--secondary btn--small" type="submit">
                          Save role
                        </button>
                      </form>
                      <form action={renewGrant} className="inline-form">
                        <input type="hidden" name="grantId" value={g.id} />
                        <select className="input" name="days" defaultValue="7" aria-label="Renewal length">
                          <option value="7">+7 days</option>
                          <option value="30">+30 days</option>
                          <option value="90">+90 days</option>
                        </select>
                        <button className="btn btn--secondary btn--small" type="submit">
                          Renew
                        </button>
                      </form>
                    </details>
                  </div>
                  <div className="stack" style={{ alignItems: "flex-end", gap: 6 }}>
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
            })}
            {active.length > 0 && (
              <p className="tiny" style={{ marginTop: 12 }}>
                Ending access cuts future access at once. The clinician&apos;s list and any open record go back to denied.
              </p>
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
                        <div>
                          <b>{g.clinician}</b>
                          {g.clinic_name ? <span> · {g.clinic_name}</span> : null}
                        </div>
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
        )}

        {(hasTeam || inbox.length > 0) && (
          <section className="card" id="messages">
            <div className="spread">
              <span className="card-title">Messages</span>
              {unread > 0 && (
                <form action={markPatientMessagesRead}>
                  <button className="btn btn--secondary btn--small" type="submit">
                    Mark {unread} read
                  </button>
                </form>
              )}
            </div>
            {inbox.length === 0 && <div className="empty">No messages yet. Your clinician can write here.</div>}
            {inbox.map((m) => (
              <div className="row" key={m.id} style={{ alignItems: "flex-start" }}>
                <div className="t">
                  <div className="l">
                    {m.sender_role === "patient" ? "You" : m.clinician}
                    {!m.read_at && m.sender_role === "clinician" && (
                      <span className="pill pill--info" style={{ marginLeft: 8 }}>
                        New
                      </span>
                    )}
                  </div>
                  <div className="s" style={{ whiteSpace: "pre-wrap" }}>
                    {m.body}
                  </div>
                  <div className="tiny">{shortDate(m.created_at)}</div>
                </div>
              </div>
            ))}
            {active.length > 0 && (
              <form action={replyToClinicianAction} className="form-grid" style={{ marginTop: 12 }}>
                <div className="field">
                  <label htmlFor="reply-clinician">Reply to</label>
                  <select id="reply-clinician" className="input" name="clinicianId" required>
                    {active.map((g) => (
                      <option key={g.id} value={g.clinician_id}>
                        {g.clinician}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="reply-body">Your reply</label>
                  <textarea
                    id="reply-body"
                    className="input"
                    name="body"
                    rows={3}
                    maxLength={2000}
                    required
                    placeholder="Ask a question or add context…"
                  />
                </div>
                <button className="btn btn--secondary" type="submit">
                  Send reply
                </button>
              </form>
            )}
          </section>
        )}

        {views.length > 0 && (
          <section className="card" id="views">
            <span className="card-title">Who has looked</span>
            {views.map((v) => (
              <div className="row" key={`${v.grant_id}-${v.viewed_day}`}>
                <div className="t">
                  <div className="l">{v.clinician}</div>
                  <div className="s">{shortDate(v.viewed_at)}</div>
                </div>
              </div>
            ))}
          </section>
        )}

        <details className="card" open={!hasTeam}>
          <summary className="card-title">{hasTeam ? "Add another clinician" : "Invite or add a clinician"}</summary>
          <div className="stack" style={{ marginTop: 10 }}>
            <details className="sub-fold" open={clinicians.length > 0}>
              <summary>Choose a verified clinician</summary>
              <div className="sub-body">
            {clinicians.length === 0 ? (
              <p className="small muted">
                No verified clinician is available yet. Ask your clinic to verify the clinician&apos;s registration, or use a code they give
                you.
              </p>
            ) : (
              <form action={grantShare} className="form-grid">
                <span className="card-title">Or grant directly</span>
                <p className="small muted">
                  Only active, verified clinicians at a known clinic appear here. Summary is always included.
                </p>
                <div className="field">
                  <label htmlFor="clinician">Clinician</label>
                  <select id="clinician" className="input" name="clinician" required>
                    {clinicians.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.display_name}
                        {c.title ? ` · ${c.title}` : ""}
                        {c.clinic ? ` · ${c.clinic}` : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <span className="field-label">They can see</span>
                  <p className="check" style={{ cursor: "default" }}>
                    <span>Summary: symptoms, doses and trends (always included)</span>
                  </p>
                  <label className="check">
                    <input type="checkbox" name="scope_labs" defaultChecked />
                    <span>Lab results</span>
                  </label>
                  <label className="check">
                    <input type="checkbox" name="scope_original_files" />
                    <span>Original lab files</span>
                  </label>
                  <label className="check">
                    <input type="checkbox" name="scope_amend" />
                    <span>Medication changes (they can update your dose schedule)</span>
                  </label>
                </div>
                <div className="field">
                  <label htmlFor="days">Access expires after</label>
                  <select id="days" className="input" name="days" defaultValue="7">
                    <option value="1">1 day</option>
                    <option value="7">7 days</option>
                    <option value="30">30 days</option>
                    <option value="90">90 days</option>
                  </select>
                </div>
                <button className="btn btn--primary" type="submit">
                  Grant access
                </button>
              </form>
            )}
              </div>
            </details>
            <details className="sub-fold" open={clinicians.length === 0}>
              <summary>Send a one-time code to your clinician</summary>
              <div className="sub-body">
            <InviteCreate
              action={createPatientInvite}
              title="Create a one-time code"
              blurb="Give the code to your clinician. They claim it from their page; you never have to look up their account."
              allowAmend
            />
              </div>
            </details>
            <details className="sub-fold">
              <summary>I have a code from my clinician</summary>
              <div className="sub-body">
            <InviteClaim
              action={claimInviteAction}
              title="Have a code from your clinician?"
              blurb="Enter the code your clinician gave you. Access starts immediately with the scope they proposed."
              cta="Claim access"
            />
              </div>
            </details>
          </div>
        </details>

        {invites.length > 0 && (
          <section className="card">
            <span className="card-title">Codes you created</span>
            <p className="tiny" style={{ marginBottom: 8 }}>
              A code is single use and expires on its own. The code itself cannot be shown again.
            </p>
            {invites.map((i) => (
              <div className="row" key={i.id} style={{ alignItems: "center" }}>
                <div className="t">
                  <div className="l">{scopeText(i)}</div>
                  <div className="s">
                    {i.days} day{i.days === 1 ? "" : "s"} of access · code valid until {shortDate(i.expires_at)}
                  </div>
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

        <section className="card">
          <div className="spread">
            <span className="card-title">Recent updates</span>
            {unreadNotices > 0 && (
              <form action={markAllNotificationsRead}>
                <button className="btn btn--secondary btn--small" type="submit">
                  Mark read
                </button>
              </form>
            )}
          </div>
          {notices.length === 0 && <div className="empty">Nothing yet.</div>}
          {notices.map((n) => (
            <div className="row" key={n.id} style={{ alignItems: "flex-start" }}>
              <div className="t">
                <div className="l">
                  {n.title}
                  {!n.read_at && (
                    <span className="pill pill--info" style={{ marginLeft: 8 }}>
                      New
                    </span>
                  )}
                </div>
                <div className="s">{n.body}</div>
                <div className="tiny">
                  {shortDate(n.created_at)} · {deliveryText(n.delivery_status)}
                </div>
              </div>
            </div>
          ))}
          <p className="tiny" style={{ marginTop: 10 }}>
            {deliveryChannel()}
          </p>
        </section>
      </div>
    </main>
  );
}
