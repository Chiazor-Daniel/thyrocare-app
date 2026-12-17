import Link from "next/link";
import { inviteStaff, setStaffStatus, signOut, updateClinic, verifyClinician } from "@/app/actions";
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

const STATUS_TEXT: Record<string, string> = { active: "Active", invited: "Invited", suspended: "Suspended" };
const ERROR_TEXT: Record<string, string> = {
  fields: "Check the name and email, then try again.",
  exists: "An account already uses that email.",
  noclinic: "Your account is not linked to a clinic.",
  verification: "The registry did not verify that registration number. Check it with the clinician.",
};

export default async function ClinicAdmin({
  searchParams,
}: {
  searchParams: Promise<{ toast?: string; invited?: string; dev?: string; error?: string }>;
}) {
  const u = await requireClinicAdmin();
  const sp = await searchParams;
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
    <main className="page" style={{ maxWidth: 720, margin: "0 auto", width: "100%" }}>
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
        Manage your clinic&apos;s staff and settings. This role has no access to patient records — patients choose which clinician they share
        with.
      </p>
      <div className="wrap">
        <Toast msg={sp.toast} />
        {sp.error && ERROR_TEXT[sp.error] && <div className="toast toast--error">{ERROR_TEXT[sp.error]}</div>}
        {sp.invited && (
          <div className="toast">
            Invitation sent to {sp.invited}. They set a password from the emailed link.
            {sp.dev && !env.resetWebhookUrl && (
              <>
                {" "}
                No email service is configured —{" "}
                <Link className="link" href={`/reset-password?token=${encodeURIComponent(sp.dev)}`} style={{ color: "var(--accent-text)" }}>
                  open the reset link
                </Link>
                .
              </>
            )}
          </div>
        )}

        {!clinic ? (
          <div className="card">
            <p className="small">No clinic is linked to this account. Ask the system administrator to assign one.</p>
          </div>
        ) : (
          <>
            <section className="card" aria-labelledby="staff-heading">
              <h2 id="staff-heading" className="card-title">
                Staff
              </h2>
              <p className="small" style={{ marginBottom: 12 }}>
                {staff.length} {staff.length === 1 ? "account" : "accounts"} at {clinic.name}.
              </p>
              <div className="stack">
                {staff.length === 0 && <p className="small">No clinicians yet. Invite the first one below.</p>}
                {staff.map((s) => {
                  const status = s.account_status ?? "active";
                  return (
                    <div key={s.id} className="row" style={{ alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                      <div style={{ flex: "1 1 180px", minWidth: 0 }}>
                        <div style={{ fontWeight: 600 }}>{s.display_name}</div>
                        <div className="small">
                          {s.title || "Clinician"} · {s.email}
                        </div>
                      </div>
                      <span className={`pill pill--${status === "active" ? "taken" : status === "invited" ? "info" : "missed"}`}>
                        {STATUS_TEXT[status] ?? status}
                      </span>
                      <span className={`pill ${s.verification_status === "verified" ? "pill--taken" : "pill--info"}`}>
                        {s.verification_status === "verified" ? "Verified" : "Unverified"}
                      </span>
                      {s.verification_status === "verified" && (
                        <span className="tiny">
                          {s.verification_source === "registry" ? "Registry" : "Clinic attestation"}
                          {s.verification_reference ? ` · ${s.verification_reference}` : s.license_id ? ` · ${s.license_id}` : ""}
                        </span>
                      )}
                      {s.verification_status !== "verified" && (
                        <form action={verifyClinician} style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                          <input type="hidden" name="userId" value={s.id} />
                          <input
                            className="input"
                            name="licenseId"
                            placeholder="Registration no."
                            maxLength={40}
                            required
                            aria-label={`Registration number for ${s.display_name}`}
                            style={{ flex: "1 1 130px", minWidth: 0, width: 150 }}
                          />
                          <button className="btn btn--secondary btn--small" type="submit">
                            Verify
                          </button>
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
                  );
                })}
              </div>
            </section>

            <section className="card" aria-labelledby="invite-heading" style={{ marginTop: 16 }}>
              <h2 id="invite-heading" className="card-title">
                Invite a clinician
              </h2>
              <p className="small" style={{ marginBottom: 12 }}>
                They get an email link to set a password. New accounts are unverified: record their registration number in the staff list to verify and activate
                them. Patients cannot grant access to an unverified account. The invitation stays visible until they sign in.
              </p>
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
                <button className="btn btn--primary" type="submit">
                  Send invitation
                </button>
              </form>
            </section>

            <section className="card" aria-labelledby="settings-heading" style={{ marginTop: 16 }}>
              <h2 id="settings-heading" className="card-title">
                Clinic settings
              </h2>
              <form action={updateClinic} className="form-grid">
                <div className="field">
                  <label htmlFor="name">Clinic name</label>
                  <input id="name" className="input" name="name" defaultValue={clinic.name} maxLength={120} required />
                </div>
                <div className="field">
                  <label htmlFor="timezone">Clinic time zone</label>
                  <select id="timezone" className="input" name="timezone" defaultValue={clinic.timezone}>
                    <option value="Africa/Lagos">Africa/Lagos</option>
                    <option value="Europe/London">Europe/London</option>
                    <option value="America/New_York">America/New_York</option>
                  </select>
                </div>
                <button className="btn btn--secondary" type="submit">
                  Save settings
                </button>
              </form>
            </section>

            <p className="small" style={{ marginTop: 18 }}>
              Looking for patient records? A clinician sees only patients who shared a record with them.{" "}
              <Link className="link" href="/sign-in" style={{ color: "var(--accent-text)" }}>
                Switch account
              </Link>
            </p>
          </>
        )}
      </div>
    </main>
  );
}
