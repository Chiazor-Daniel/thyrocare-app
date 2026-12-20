import TimezoneField from "@/components/TimezoneField";
import Link from "next/link";
import { createClinicAdmin, signOut, createClinic, markRequestHandled } from "@/app/actions";
import Toast from "@/components/Toast";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { dbSizeBytes } from "@/lib/metrics";
import { requireSystemAdmin } from "@/lib/session";

type RoleCount = { role: string; n: number };
type ClinicOption = { id: number; name: string };
type Tab = "accounts" | "requests" | "onboarding" | "configuration";
type RequestRow = { id: number; name: string; email: string; organisation: string; role_title: string | null; message: string | null; created_at: string; handled_at: string | null };
const TABS: readonly [Tab, string][] = [
  ["accounts", "Accounts"],
  ["requests", "Requests"],
  ["onboarding", "Onboarding"],
  ["configuration", "Configuration"],
];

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
  searchParams: Promise<{ tab?: string; toast?: string; invited?: string; dev?: string; error?: string }>;
}) {
  const u = await requireSystemAdmin();
  const sp = await searchParams;
  const tab: Tab = TABS.some(([key]) => key === sp.tab) ? (sp.tab as Tab) : "accounts";
  const roles = db.prepare("SELECT role, COUNT(*) AS n FROM users GROUP BY role ORDER BY role").all() as RoleCount[];
  const clinicList = db.prepare("SELECT id, name FROM clinics ORDER BY name").all() as ClinicOption[];
  const clinics = clinicList.length;
  const requests = db.prepare("SELECT * FROM access_requests ORDER BY handled_at IS NOT NULL, id DESC LIMIT 100").all() as RequestRow[];
  const openRequests = requests.filter((r) => !r.handled_at).length;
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

  const addClinicForm = (
    <form action={createClinic} className="form-grid">
      <div className="field">
        <label htmlFor="clinic-name">Clinic or hospital name</label>
        <input id="clinic-name" className="input" name="name" maxLength={120} required />
      </div>
      <div className="field">
        <label htmlFor="clinic-tz">Time zone</label>
        <TimezoneField id="clinic-tz" defaultValue="Europe/Berlin" detect />
      </div>
      <div className="form-actions">
        <button className="btn btn--primary" type="submit">Add clinic</button>
      </div>
    </form>
  );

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
      <h1 className="page-title">System administration</h1>
      <p className="page-sub">
        Operations view. Patient health data is not shown here and is not readable with this role — every read of a record is audited against the grant that allowed it.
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
            {devLink && !env.resetWebhookUrl ? (
              <>
                Account created for {sp.invited}. Email is not set up, so nothing was sent. Give them this one-time link (valid for 3 days):
                <input className="input" readOnly value={`${env.appBaseUrl.replace(/\/$/, "")}${devLink}`} aria-label="One-time setup link" style={{ marginTop: 8 }} />
              </>
            ) : (
              <>Account created for {sp.invited}. They set a password from the emailed link.</>
            )}
          </div>
        )}

        <nav className="record-tabs" aria-label="System administration sections">
          {TABS.map(([key, label]) => (
            <Link
              key={key}
              href={`/system-admin?tab=${key}`}
              className={tab === key ? "active" : undefined}
              aria-current={tab === key ? "page" : undefined}
            >
              {label}
              {key === "onboarding" && clinics > 0 && <span className="tab-count">{clinics}</span>}
              {key === "requests" && openRequests > 0 && <span className="tab-count">{openRequests}</span>}
            </Link>
          ))}
        </nav>

        {tab === "accounts" && clinics === 0 && (
          <div className="notice-strip" role="status">
            <p className="small"><strong>Start here:</strong> add your first clinic or hospital, then create its administrator. They invite the clinicians.</p>
            <Link className="btn btn--primary btn--small" href="/system-admin?tab=onboarding">Add your first clinic</Link>
          </div>
        )}

        {tab === "accounts" && (
          <article className="sheet">
            <header className="sheet-head">
              <div>
                <h2 id="accounts-heading" className="section-title">Account totals</h2>
                <p className="tiny">Aggregate counts only; no patient identities or clinical values.</p>
              </div>
            </header>
            <div className="stack">
              <div className="row">
                <div className="t"><div className="l">Clinics</div></div>
                <div className="v">{clinics}</div>
              </div>
              {roles.map((r) => (
                <div key={r.role} className="row">
                  <div className="t"><div className="l">{ROLE_LABEL[r.role] ?? r.role}</div></div>
                  <div className="v">{r.n}</div>
                </div>
              ))}
            </div>

            <section className="sheet-sec" aria-labelledby="checks-heading">
              <div className="section-head">
                <div>
                  <h2 id="checks-heading" className="section-title">Operational checks</h2>
                  <p className="tiny">Read-only endpoints for deployment health and product totals.</p>
                </div>
              </div>
              <div className="stack">
                <Link className="row" href="/status">
                  <div className="t">
                    <div className="l">Status and product metrics</div>
                    <div className="s">Aggregate counts only</div>
                  </div>
                  <span className="v">→</span>
                </Link>
                <a className="row" href="/api/health" target="_blank" rel="noreferrer">
                  <div className="t">
                    <div className="l">Health probe</div>
                    <div className="s">200 when the database answers, 503 otherwise</div>
                  </div>
                  <span className="v">→</span>
                </a>
                <a className="row" href="/api/metrics" target="_blank" rel="noreferrer">
                  <div className="t">
                    <div className="l">Prometheus metrics</div>
                    <div className="s">{env.metricsToken ? "Requires the bearer token" : "No token configured"}</div>
                  </div>
                  <span className="v">→</span>
                </a>
              </div>
            </section>
          </article>
        )}

        {tab === "requests" && (
          <section aria-labelledby="requests-heading">
            <div className="section-head">
              <div>
                <h2 id="requests-heading" className="section-title">Clinic access requests</h2>
                <p className="tiny">From the public form. Reply by email, then add the clinic under Onboarding.</p>
              </div>
              <span className="count-badge">{openRequests}</span>
            </div>
            {requests.length === 0 ? (
              <div className="empty-state"><p>No requests yet. The form is at /request-access.</p></div>
            ) : (
              requests.map((r) => (
                <div className="grant" key={r.id}>
                  <div className="grant-main">
                    <div className="grant-title">
                      <h3>{r.organisation}</h3>
                    </div>
                    <p className="small">{r.name}{r.role_title ? `, ${r.role_title}` : ""}</p>
                    <p className="small"><a className="link link--inline" href={`mailto:${r.email}`}>{r.email}</a></p>
                    {r.message && <p className="small muted">{r.message}</p>}
                    <p className="tiny">{new Date(r.created_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</p>
                  </div>
                  <div className="grant-side">
                    {r.handled_at ? (
                      <span className="pill pill--taken">Handled</span>
                    ) : (
                      <form action={markRequestHandled}>
                        <input type="hidden" name="requestId" value={r.id} />
                        <button className="btn btn--secondary btn--small" type="submit">Mark handled</button>
                      </form>
                    )}
                  </div>
                </div>
              ))
            )}
          </section>
        )}

        {tab === "onboarding" && (
          <section className="sheet workflow-card" aria-labelledby="onboarding-heading">
            <div className="section-head">
              <div>
                <h2 id="onboarding-heading" className="section-title">Onboard a clinic</h2>
                <p className="tiny">{clinicList.length === 0 ? "Step 1 of 2: add the clinic. Then you create its administrator, who takes over staff invitations and verification." : "Clinic added. Now create its administrator, who takes over staff invitations and verification."}</p>
              </div>
            </div>

            {clinicList.length === 0 ? (
              <div className="workflow-step">
                <span className="step-number" aria-hidden="true">1</span>
                <div className="step-body">
                  <h3>Add the clinic or hospital</h3>
                  {addClinicForm}
                </div>
              </div>
            ) : (
              <>
                <div className="workflow-step">
                  <span className="step-number" aria-hidden="true">2</span>
                  <div className="step-body">
                    <h3>Create the administrator for a clinic</h3>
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
                        <span className="form-help">They receive a one-time link to set their own password.</span>
                      </div>
                      <div className="form-actions">
                        <button className="btn btn--primary" type="submit">Create account</button>
                      </div>
                    </form>
                  </div>
                </div>
                <hr className="sep" />
                <details className="filter-fold">
                  <summary className="btn btn--secondary btn--small">Add another clinic</summary>
                  <div style={{ marginTop: 12 }}>{addClinicForm}</div>
                </details>
                <p className="tiny" style={{ marginTop: 10 }}>Clinics so far: {clinicList.map((c) => c.name).join(", ")}</p>
              </>
            )}
          </section>
        )}

        {tab === "configuration" && (
          <section className="sheet" aria-labelledby="config-heading">
            <div className="section-head">
              <div>
                <h2 id="config-heading" className="section-title">Configuration</h2>
                <p className="tiny">Values come from the process environment at boot. Change them in the deployment, not here.</p>
              </div>
            </div>
            <div className="stack">
              {config.map(([k, v]) => (
                <div key={k} className="row">
                  <div className="t"><div className="l">{k}</div></div>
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
            <p className={`notice-strip small ${hardened ? "" : "muted"}`} style={{ marginTop: 14 }}>
              {hardened
                ? "Hardened profile: demo sign-in off, secure cookies, MFA enforced and a metrics token required."
                : "Relaxed profile for trying the product. The hardened profile is documented in docs/runbook.md (Hardened deployment)."}
            </p>
          </section>
        )}

        <p className="small muted page-footnote">
          Need to suspend a clinician or change a clinic name? A clinic administrator does that from their own account.
          {env.demoMode && (
            <>
              {" "}
              <Link className="link link--inline" href="/sign-in">Switch account</Link>
            </>
          )}
        </p>
      </div>
    </main>
  );
}
