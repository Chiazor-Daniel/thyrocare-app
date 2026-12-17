import Link from "next/link";
import { createClinicAdmin, signOut, createClinic } from "@/app/actions";
import Toast from "@/components/Toast";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { dbSizeBytes } from "@/lib/metrics";
import { requireSystemAdmin } from "@/lib/session";

type RoleCount = { role: string; n: number };
type ClinicOption = { id: number; name: string };

const ERROR_TEXT: Record<string, string> = {
  fields: "Check the name, email and clinic, then try again.",
  exists: "An account already uses that email.",
  noclinic: "Choose an existing clinic.",
  clinicfields: "Enter a clinic name.",
  clinicexists: "A clinic with that name already exists.",
};

const ROLE_LABEL: Record<string, string> = {
  patient: "Patients",
  clinician: "Clinicians",
  clinic_admin: "Clinic administrators",
  system_admin: "System administrators",
};

function flag(on: boolean) {
  return on ? "on" : "off";
}

export default async function SystemAdmin({
  searchParams,
}: {
  searchParams: Promise<{ toast?: string; invited?: string; dev?: string; error?: string }>;
}) {
  const u = await requireSystemAdmin();
  const sp = await searchParams;
  const roles = db.prepare("SELECT role, COUNT(*) AS n FROM users GROUP BY role ORDER BY role").all() as RoleCount[];
  const clinicList = db.prepare("SELECT id, name FROM clinics ORDER BY name").all() as ClinicOption[];
  const clinics = clinicList.length;
  const size = dbSizeBytes();
  const verifiedClinicians = (
    db.prepare("SELECT COUNT(*) AS n FROM clinician_profiles WHERE verification_status = 'verified'").get() as { n: number }
  ).n;
  const devLink = sp.invited && sp.dev ? `/reset-password?token=${encodeURIComponent(sp.dev)}` : null;

  const hardened = !env.demoMode && env.mfaEnforced && env.cookieSecure && Boolean(env.metricsToken);

  const config: [string, string][] = [
    ["Environment", env.nodeEnv],
    ["Public base URL", env.appBaseUrl],
    ["Demo sign-in", flag(env.demoMode)],
    ["MFA enforced", flag(env.mfaEnforced)],
    ["Secure cookies", flag(env.cookieSecure)],
    ["Metrics token", flag(Boolean(env.metricsToken))],
    ["Alert webhook", flag(Boolean(env.alertWebhookUrl))],
    ["Password-reset webhook", flag(Boolean(env.resetWebhookUrl))],
    ["Notification webhook", flag(Boolean(env.notifyWebhookUrl))],
    ["Log level", env.logLevel],
    ["Database size", size === null ? "unknown" : `${(size / 1024).toFixed(0)} KiB`],
  ];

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
      <h1 className="page-title">System administration</h1>
      <p className="page-sub">
        Operations view. Patient health data is not shown here and is not readable with this role — every read of a record is audited against the
        grant that allowed it.
      </p>
      <div className="wrap">
        <Toast msg={sp.toast} />
        {sp.error && ERROR_TEXT[sp.error] && <div className="toast toast--error">{ERROR_TEXT[sp.error]}</div>}
        {sp.invited && (
          <div className="toast">
            Account created for {sp.invited}. They set a password from the emailed link.
            {devLink && !env.resetWebhookUrl && (
              <>
                {" "}
                No email service is configured —{" "}
                <Link className="link" href={devLink} style={{ color: "var(--accent-text)" }}>
                  open the reset link
                </Link>
                .
              </>
            )}
          </div>
        )}
        <section className="card" aria-labelledby="accounts-heading">
          <h2 id="accounts-heading" className="card-title">
            Accounts
          </h2>
          <div className="stack">
            <div className="row">
              <div className="t">
                <div className="l">Clinics</div>
              </div>
              <div className="v">{clinics}</div>
            </div>
            {roles.map((r) => (
              <div key={r.role} className="row">
                <div className="t">
                  <div className="l">{ROLE_LABEL[r.role] ?? r.role}</div>
                </div>
                <div className="v">{r.n}</div>
              </div>
            ))}
          </div>
        </section>

        <section className="card" aria-labelledby="create-clinic-heading" style={{ marginTop: 16 }}>
          <h2 id="create-clinic-heading" className="card-title">
            Add a clinic or hospital
          </h2>
          <p className="small" style={{ marginBottom: 12 }}>
            Step 1 of onboarding a clinic. Then create its administrator, who invites and verifies the clinicians.
          </p>
          <form action={createClinic} className="form-grid">
            <div className="field">
              <label htmlFor="clinic-name">Clinic or hospital name</label>
              <input id="clinic-name" className="input" name="name" maxLength={120} required />
            </div>
            <div className="field">
              <label htmlFor="clinic-tz">Time zone</label>
              <select id="clinic-tz" className="input" name="timezone" defaultValue="Africa/Lagos">
                <option value="Africa/Lagos">Africa/Lagos (WAT)</option>
                <option value="Europe/London">Europe/London</option>
                <option value="America/New_York">America/New_York</option>
              </select>
            </div>
            <button className="btn btn--secondary" type="submit">
              Add clinic
            </button>
          </form>
        </section>

        <section className="card" aria-labelledby="create-admin-heading" style={{ marginTop: 16 }}>
          <h2 id="create-admin-heading" className="card-title">
            Step 2 · Create a clinic administrator
          </h2>
          <p className="small" style={{ marginBottom: 12 }}>
            The clinic administrator manages that clinic&apos;s clinicians and settings. They get an email link to set their own password.
          </p>
          {clinicList.length === 0 ? (
            <p className="small">No clinics exist yet.</p>
          ) : (
            <form action={createClinicAdmin} className="form-grid">
              <div className="field">
                <label htmlFor="adminName">Name</label>
                <input id="adminName" className="input" name="displayName" maxLength={80} required />
              </div>
              <div className="field">
                <label htmlFor="adminEmail">Work email</label>
                <input id="adminEmail" className="input" name="email" type="email" autoComplete="off" maxLength={254} required />
              </div>
              <div className="field">
                <label htmlFor="adminClinic">Clinic</label>
                <select id="adminClinic" className="input" name="clinicId" required>
                  {clinicList.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <button className="btn btn--primary" type="submit">
                Create account
              </button>
            </form>
          )}
        </section>

        <section className="card" aria-labelledby="config-heading" style={{ marginTop: 16 }}>
          <h2 id="config-heading" className="card-title">
            Configuration
          </h2>
          <div className="stack">
            {config.map(([k, v]) => (
              <div key={k} className="row">
                <div className="t">
                  <div className="l">{k}</div>
                </div>
                <div className="v">{v}</div>
              </div>
            ))}
            <div className="row">
              <div className="t">
                <div className="l">Verified clinicians</div>
                <div className="s">Clinic attestations; required before a patient can grant access</div>
              </div>
              <div className="v">{verifiedClinicians}</div>
            </div>
          </div>
          <p className="small" style={{ marginTop: 10 }}>
            Values come from the process environment at boot. Change them in the deployment, not here.
          </p>
          <p className="small" style={{ marginTop: 6 }}>
            {hardened
              ? "Hardened profile: demo sign-in off, secure cookies, MFA enforced and a metrics token required."
              : "Public demo profile. The hardened profile is documented in docs/runbook.md (Hardened deployment)."}
          </p>
        </section>

        <section className="card" aria-labelledby="checks-heading" style={{ marginTop: 16 }}>
          <h2 id="checks-heading" className="card-title">
            Checks
          </h2>
          <div className="stack">
            <Link className="row" href="/status">
              <div className="t">
                <div className="l">Status and product metrics</div>
                <div className="s">Aggregate counts only</div>
              </div>
              <span className="v">→</span>
            </Link>
            <Link className="row" href="/api/health">
              <div className="t">
                <div className="l">Health probe</div>
                <div className="s">200 when the database answers, 503 otherwise</div>
              </div>
              <span className="v">→</span>
            </Link>
            <Link className="row" href="/api/metrics">
              <div className="t">
                <div className="l">Prometheus metrics</div>
                <div className="s">{env.metricsToken ? "Requires the bearer token" : "No token configured"}</div>
              </div>
              <span className="v">→</span>
            </Link>
          </div>
        </section>

        <p className="small" style={{ marginTop: 18 }}>
          Need to suspend a clinician or change a clinic name? A clinic administrator does that from their own account.
        </p>
      </div>
    </main>
  );
}
