import TimezoneField from "@/components/TimezoneField";
import Link from "next/link";
import { inviteStaff, resendStaffLink, setStaffStatus, updateClinic, verifyClinician } from "@/app/actions";
import AdminHead from "@/components/AdminHead";
import CopyLink from "@/components/CopyLink";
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
  ["clinic", "Settings"],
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
      <AdminHead email={u.email} title={clinic?.name ?? "Clinic administration"} sub="Staff and clinic settings. Patient records are not visible to this role." />
      <div className="wrap wrap--read">
        <Toast msg={sp.toast} />
        {sp.error && ERROR_TEXT[sp.error] && (
          <div className="toast toast--error" role="alert">
            {ERROR_TEXT[sp.error]}
          </div>
        )}
        {sp.invited && (
          sp.dev && !env.resetWebhookUrl
            ? <CopyLink who={sp.invited} url={`${env.appBaseUrl.replace(/\/$/, "")}/reset-password?token=${encodeURIComponent(sp.dev)}`} />
            : <div className="toast" role="status">Invitation sent to {sp.invited}. They set a password from the emailed link.</div>
        )}

        {!clinic ? (
          <div className="blank">
            <h2>No clinic linked</h2>
            <p>Ask the system administrator to assign this account to a clinic.</p>
          </div>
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
                <h2 id="staff-heading" className="sr-only">Staff</h2>
                {staff.length === 0 ? (
                  <div className="blank">
                    <h2>Invite your first clinician</h2>
                    <p>They set their own password. You then record their registration number, and patients can choose them.</p>
                    <Link className="btn btn--primary" href="/clinic-admin?tab=invite">Invite a clinician</Link>
                  </div>
                ) : (
                  staff.map((s) => {
                    const status = s.account_status ?? "active";
                    return (
                      <div className="staff-row" key={s.id}>
                        <div className="staff-main">
                          <strong>{s.display_name}</strong>
                          <span className="tiny">{s.title || "Clinician"}, {s.email}</span>
                          {s.verification_status === "verified" && (
                            <span className="tiny">Registration {s.verification_reference ?? s.license_id ?? "recorded"}{s.verification_source === "registry" ? ", checked with the registry" : ""}</span>
                          )}
                        </div>
                        <div className="staff-status">
                          <span className={`pill pill--${status === "active" ? "taken" : status === "invited" ? "info" : "missed"}`}>
                            {STATUS_TEXT[status] ?? status}
                          </span>
                          <span className={`pill ${s.verification_status === "verified" ? "pill--taken" : "pill--info"}`}>
                            {s.verification_status === "verified" ? "Verified" : "Needs verification"}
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
                <h2 id="invite-heading" className="section-title">Invite a clinician</h2>
                <p className="lead">They set their own password. Patients can choose them once you record their registration number.</p>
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
                    <button className="btn btn--primary" type="submit">Create invitation</button>
                  </div>
                </form>
              </section>
            )}

            {tab === "clinic" && (
              <section className="sheet workflow-card" aria-labelledby="settings-heading">
                <h2 id="settings-heading" className="sr-only">Clinic settings</h2>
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
                  </div>
                </form>
              </section>
            )}

          </>
        )}
      </div>
    </main>
  );
}
