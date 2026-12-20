import TimezoneField from "@/components/TimezoneField";
import Link from "next/link";
import { inviteStaff, resendStaffLink, setStaffStatus, signOut, updateClinic, verifyClinician } from "@/app/actions";
import Toast from "@/components/Toast";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import { requireClinicAdmin } from "@/lib/session";
import { db } from "@/lib/db";
import { env } from "@/lib/env";

type ClinicRow = { id: number; name: string; timezone: string };
type StaffRow = {
  id: number;
  email: string;
  display_name: string;
  title: string | null;
  account_status: string | null;
  verification_status: string | null;
  license_id: string | null;
  verification_source: string | null;
  verification_reference: string | null;
};

type Tab = "staff" | "invite" | "clinic";
const TABS: readonly [Tab, string][] = [
  ["staff", "Staff"],
  ["invite", "Invite clinician"],
  ["clinic", "Clinic settings"],
];

const STATUS_TEXT: Record<string, string> = { active: "Active", invited: "Invited", suspended: "Suspended" };
const ERROR_TEXT: Record<string, string> = {
  fields: "Check the details and try again.",
  exists: "An account already uses that email.",
  noclinic: "Your account is not linked to a clinic.",
  verification: "The registry did not verify that registration number. Check it with the clinician.",
};

export default async function ClinicAdmin({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; toast?: string; invited?: string; dev?: string; error?: string }>;
}) {
  const u = await requireClinicAdmin();
  const sp = await searchParams;
  const tab: Tab = TABS.some(([key]) => key === sp.tab) ? (sp.tab as Tab) : "staff";
  const clinic = db
    .prepare("SELECT c.* FROM clinics c JOIN clinician_profiles cp ON cp.clinic_id = c.id WHERE cp.user_id = ?")
    .get(u.id) as ClinicRow | undefined;
  const staff = clinic
    ? (db
        .prepare(
          `SELECT u.id, u.email, u.display_name, cp.title, cp.account_status, cp.verification_status, cp.license_id,
                  cp.verification_source, cp.verification_reference
           FROM users u JOIN clinician_profiles cp ON cp.user_id = u.id
           WHERE cp.clinic_id = ? AND u.role = 'clinician'
           ORDER BY cp.verification_status = 'verified', cp.account_status = 'suspended', u.display_name`
        )
        .all(clinic.id) as StaffRow[])
    : [];

  return (
    <main className="page">
      <header className="topbar">
        <div>
          <div className="brand">ThyroCare</div>
          <div className="who">{u.email}</div>
        </div>
        <form action={signOut}>
          <button className="btn btn--secondary btn--small" type="submit">
            Sign out
          </button>
        </form>
      </header>
      <h1 className="page-title">Clinic administration</h1>
      <p className="page-sub">
        Manage your clinic&apos;s staff and settings. This role has no access to patient records — patients choose which clinician they share with.
      </p>
      <div className="wrap wrap--read">
        <Toast msg={sp.toast} />
        {sp.error && ERROR_TEXT[sp.error] && (
          <div className="toast toast--error" role="alert">
            {ERROR_TEXT[sp.error]}
          </div>
        )}
        {sp.invited && (
          <div className="toast" role="status">
            {sp.dev && !env.resetWebhookUrl ? (
              <>
                Account created for {sp.invited}. Email is not set up, so nothing was sent. Give them this one-time link (valid for 3 days):
                <input className="input" readOnly value={`${env.appBaseUrl.replace(/\/$/, "")}/reset-password?token=${encodeURIComponent(sp.dev)}`} aria-label="One-time setup link" style={{ marginTop: 8 }} />
              </>
            ) : (
              <>Invitation sent to {sp.invited}. They set a password from the emailed link.</>
            )}
          </div>
        )}

        {!clinic ? (
          <section className="sheet empty-state">
            <h2 className="section-title">No clinic linked</h2>
            <p className="small muted">Ask the system administrator to assign this account to a clinic.</p>
          </section>
        ) : (
          <>
            <nav className="record-tabs" aria-label="Clinic administration sections">
              {TABS.map(([key, label]) => (
                <Link
                  key={key}
                  href={`/clinic-admin?tab=${key}`}
                  className={tab === key ? "active" : undefined}
                  aria-current={tab === key ? "page" : undefined}
                >
                  {label}
                  {key === "staff" && <span className="tab-count">{staff.length}</span>}
                </Link>
              ))}
            </nav>

            {tab === "staff" && (
              <section className="sheet staff-list" aria-labelledby="staff-heading">
                <div className="section-head">
                  <div>
                    <h2 id="staff-heading" className="section-title">Staff roster</h2>
                    <p className="tiny">Verify registration numbers and control who can sign in at {clinic.name}.</p>
                  </div>
                  <span className="count-badge">{staff.length}</span>
                </div>
                {staff.length === 0 ? (
                  <div className="empty-state">
                    <p>No clinicians yet. Invite the first one to get started.</p>
                    <Link className="btn btn--secondary btn--small" href="/clinic-admin?tab=invite">Invite a clinician</Link>
                  </div>
                ) : (
                  staff.map((s) => {
                    const status = s.account_status ?? "active";
                    return (
                      <div className="staff-row" key={s.id}>
                        <div className="staff-main">
                          <strong>{s.display_name}</strong>
                          <span className="tiny">{s.title || "Clinician"} · {s.email}</span>
                          {s.verification_status === "verified" && (
                            <span className="tiny">
                              {s.verification_source === "registry" ? "Registry" : "Clinic attestation"}
                              {s.verification_reference ? ` · ${s.verification_reference}` : s.license_id ? ` · ${s.license_id}` : ""}
                            </span>
                          )}
                        </div>
                        <div className="staff-status">
                          <span className={`pill pill--${status === "active" ? "taken" : status === "invited" ? "info" : "missed"}`}>
                            {STATUS_TEXT[status] ?? status}
                          </span>
                          <span className={`pill ${s.verification_status === "verified" ? "pill--taken" : "pill--info"}`}>
                            {s.verification_status === "verified" ? "Verified" : "Unverified"}
                          </span>
                        </div>
                        <div className="staff-actions">
                          {s.verification_status !== "verified" && (
                            <form action={verifyClinician} className="staff-verify">
                              <input type="hidden" name="userId" value={s.id} />
                              <input
                                className="input"
                                name="licenseId"
                                placeholder="Registration no."
                                maxLength={40}
                                required
                                aria-label={`Registration number for ${s.display_name}`}
                              />
                              <button className="btn btn--secondary btn--small" type="submit">
                                Verify
                              </button>
                            </form>
                          )}
                          {status === "invited" && (
                            <form action={resendStaffLink}>
                              <input type="hidden" name="userId" value={s.id} />
                              <button className="btn btn--secondary btn--small" type="submit">New setup link</button>
                            </form>
                          )}
                          {status !== "suspended" ? (
                            <ConfirmSubmit
                              action={setStaffStatus}
                              fields={{ userId: s.id, status: "suspended" }}
                              title={`Suspend ${s.display_name}?`}
                              body="They are signed out everywhere and cannot sign in until someone reactivates them. Patient records are not affected."
                              confirm="Suspend account"
                              trigger="Suspend"
                            />
                          ) : (
                            <form action={setStaffStatus}>
                              <input type="hidden" name="userId" value={s.id} />
                              <input type="hidden" name="status" value="active" />
                              <button className="btn btn--secondary btn--small" type="submit">
                                Reactivate
                              </button>
                            </form>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </section>
            )}

            {tab === "invite" && (
              <section className="sheet workflow-card" aria-labelledby="invite-heading">
                <div className="section-head">
                  <div>
                    <h2 id="invite-heading" className="section-title">Invite a clinician</h2>
                    <p className="tiny">
                      They receive an email link to set a password. New accounts stay unverified until you record their registration number.
                    </p>
                  </div>
                </div>
                <form action={inviteStaff} className="form-grid">
                  <div className="field">
                    <label htmlFor="displayName">Name</label>
                    <input id="displayName" className="input" name="displayName" maxLength={80} required />
                  </div>
                  <div className="field">
                    <label htmlFor="email">Work email</label>
                    <input id="email" className="input" name="email" type="email" autoComplete="off" maxLength={254} required />
                  </div>
                  <div className="field">
                    <label htmlFor="title">Role or title</label>
                    <input id="title" className="input" name="title" maxLength={80} placeholder="Consultant" />
                  </div>
                  <div className="form-actions">
                    <button className="btn btn--primary" type="submit">Send invitation</button>
                    <Link className="btn btn--ghost" href="/clinic-admin?tab=staff">Cancel</Link>
                  </div>
                </form>
              </section>
            )}

            {tab === "clinic" && (
              <section className="sheet workflow-card" aria-labelledby="settings-heading">
                <div className="section-head">
                  <div>
                    <h2 id="settings-heading" className="section-title">Clinic settings</h2>
                    <p className="tiny">These details appear to clinicians and on invitations sent from this clinic.</p>
                  </div>
                </div>
                <form action={updateClinic} className="form-grid">
                  <div className="field">
                    <label htmlFor="name">Clinic name</label>
                    <input id="name" className="input" name="name" defaultValue={clinic.name} maxLength={120} required />
                  </div>
                  <div className="field">
                    <label htmlFor="timezone">Clinic time zone</label>
                    <TimezoneField defaultValue={clinic.timezone} />
                  </div>
                  <div className="form-actions">
                    <button className="btn btn--primary" type="submit">Save settings</button>
                    <Link className="btn btn--ghost" href="/clinic-admin">Cancel</Link>
                  </div>
                </form>
              </section>
            )}

            <p className="small muted page-footnote">
              Looking for patient records? A clinician sees only patients who shared a record with them.
              {env.demoMode && (
                <>
                  {" "}
                  <Link className="link link--inline" href="/sign-in">Switch account</Link>
                </>
              )}
            </p>
          </>
        )}
      </div>
    </main>
  );
}
