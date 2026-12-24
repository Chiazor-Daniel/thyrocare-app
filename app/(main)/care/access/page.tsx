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
  openInvites,
  unreadMessages,
  viewsForPatient,
} from "@/lib/care";
import { deliverPending, grantNoticeFor } from "@/lib/notify";
import { patientTimezone } from "@/lib/queries";
import { fmtFullDate, fmtStamp } from "@/lib/when";
import Toast from "@/components/Toast";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import CareNav from "@/components/CareNav";
import type { ShareGrantRow } from "@/lib/types";

type GrantRow = ShareGrantRow & { clinician: string; title: string | null; clinic_name: string | null };

const SCOPE_NAMES: Record<string, string> = {
  summary: "Check-ins and doses",
  labs: "lab results",
  original_files: "original files",
  amend: "dose schedule changes",
};

const ROLE_LABEL: Record<string, string> = {
  primary: "Main clinician",
  specialist: "Specialist",
  other: "Other care team",
  clinician: "Clinician",
};

const scopeText = (g: { scope_json: string }) => {
  try {
    const s = JSON.parse(g.scope_json).scope as Scope[];
    return s.map((x) => SCOPE_NAMES[x] ?? x).join(", ");
  } catch {
    return SCOPE_NAMES.summary;
  }
};

const initials = (name: string) => name.replace(/^Dr\.? /, "").split(" ").map((w) => w[0]).slice(0, 2).join("");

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
  const tz = patientTimezone(u.id);

  const date = (iso: string) => fmtFullDate(iso, tz);
  return (
    <main className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Sharing</h1>
          <p className="page-sub">{active.length ? "You decide who sees your record, and for how long." : "Nobody can see your record right now."}</p>
        </div>
        {active.length > 0 && <Link className="btn btn--secondary btn--small btn--inline" href="/care/access/new">Add someone</Link>}
      </header>
      <div className="wrap wrap--read">
        <CareNav messages={messagesUnread} />
        <Toast msg={sp.toast} />
        {sp.error && <div className="toast toast--error" role="alert">{sp.error}</div>}

        {active.length === 0 && (
          <div className="blank">
            <h2>Bring your clinician in</h2>
            <p>They see your check-ins, doses and, if you choose, your labs. You set an end date and can stop it at any time.</p>
            <Link className="btn btn--primary" href="/care/access/new">Share your record</Link>
          </div>
        )}

        {active.map((g) => {
          const seen = views.find((v) => v.grant_id === g.id);
          const soon = daysUntil(g.expires_at) <= 3;
          return (
            <article className="person" key={g.id} id={`grant-${g.id}`}>
              <header>
                <span className="avatar" aria-hidden="true">{initials(g.clinician)}</span>
                <div>
                  <h2>{g.clinician}</h2>
                  <p>{[g.role && g.role !== "clinician" ? ROLE_LABEL[g.role] : g.title, g.clinic_name].filter(Boolean).join(", ")}</p>
                </div>
              </header>
              <dl>
                <div><dt>Can see</dt><dd>{scopeText(g)}</dd></div>
                <div><dt>Until</dt><dd className={soon ? "soon" : undefined}>{date(g.expires_at)}, {daysLeftLabel(g.expires_at)}</dd></div>
                <div><dt>Last opened</dt><dd>{seen ? date(seen.viewed_at) : "Not opened yet"}</dd></div>
              </dl>
              <div className="person-actions">
                <Link className="btn btn--secondary btn--small" href={`/care/messages?clinician=${g.clinician_id}`}>Message</Link>
                <details className="extend" open={soon || undefined}>
                  <summary className="btn btn--secondary btn--small">Extend or change</summary>
                  <div className="extend-body">
                    <form action={renewGrant}>
                      <input type="hidden" name="grantId" value={g.id} />
                      <span className="field-label">Extend by</span>
                      <div className="chips">
                        {[[7, "1 week"], [30, "1 month"], [90, "3 months"]].map(([d, label]) => (
                          <button key={d} className="chip-btn" type="submit" name="days" value={d}>{label}</button>
                        ))}
                      </div>
                    </form>
                    <form action={setGrantRoleAction}>
                      <input type="hidden" name="grantId" value={g.id} />
                      <span className="field-label">Their role in your care</span>
                      <div className="chips">
                        {(["primary", "specialist", "other"] as const).map((r) => (
                          <button key={r} className="chip-btn" type="submit" name="role" value={r} aria-pressed={g.role === r}>{ROLE_LABEL[r]}</button>
                        ))}
                      </div>
                    </form>
                  </div>
                </details>
                <ConfirmSubmit
                  action={revokeGrant}
                  fields={{ grantId: g.id }}
                  title={`End ${g.clinician}'s access?`}
                  body="They lose your record at once and are told. Files they already downloaded cannot be recalled."
                  confirm="End access"
                  trigger="End access"
                  className="btn btn--danger btn--small"
                />
              </div>
            </article>
          );
        })}

        {invites.length > 0 && (
          <section aria-labelledby="codes-heading">
            <h2 id="codes-heading" className="section-title">Waiting to be used</h2>
            {invites.map((i) => (
              <div className="row" key={i.id}>
                <div className="t">
                  <div className="l">One-time code, {i.days === 1 ? "1 day" : `${i.days} days`} of access</div>
                  <div className="s">{scopeText(i)}. Expires {fmtStamp(i.expires_at, tz)}</div>
                </div>
                <form action={cancelShareInvite}>
                  <input type="hidden" name="inviteId" value={i.id} />
                  <button className="btn btn--secondary btn--small" type="submit">Cancel code</button>
                </form>
              </div>
            ))}
          </section>
        )}

        {views.length > 0 && (
          <details className="fold" id="views">
            <summary>Who has looked at your record</summary>
            <ul className="plain-list">
              {views.map((v) => (
                <li key={`${v.grant_id}-${v.viewed_day}`}><span>{v.clinician}</span><time dateTime={v.viewed_at}>{date(v.viewed_at)}</time></li>
              ))}
            </ul>
          </details>
        )}
        {past.length > 0 && (
          <details className="fold">
            <summary>Ended access</summary>
            <ul className="plain-list">
              {past.map((g) => {
                const receipt = grantNoticeFor(u.id, g.id);
                return (
                  <li key={g.id}>
                    <span>{g.clinician}<small>{scopeText(g)}</small></span>
                    <time>
                      {grantStatus(g) === "revoked" ? `${g.end_reason === "replaced" ? "Replaced" : "Ended"} ${date(g.revoked_at as string)}` : `Expired ${date(g.expires_at)}`}
                      {receipt && receipt.delivery_status === "failed" ? <small>Notice not delivered</small> : null}
                    </time>
                  </li>
                );
              })}
            </ul>
          </details>
        )}
      </div>
    </main>
  );
}
