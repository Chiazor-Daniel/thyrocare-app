import { LANGS } from "@/lib/i18n";
import TimezoneField from "@/components/TimezoneField";
import Link from "next/link";
import { signOut, updateProfile } from "@/app/actions";
import Toast from "@/components/Toast";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import type { PatientProfileRow } from "@/lib/types";
import { env } from "@/lib/env";

export default async function Settings({ searchParams }: { searchParams: Promise<{ toast?: string; error?: string }> }) {
  const u = await requirePatient();
  const sp = await searchParams;
  const profile = db.prepare("SELECT * FROM patient_profiles WHERE user_id = ?").get(u.id) as PatientProfileRow | undefined;

  return (
    <main className="page" style={{ maxWidth: 560, margin: "0 auto", width: "100%" }}>
      <header className="topbar">
        <Link className="back" href="/thyroid">
          ← Thyroid
        </Link>
      </header>
      <h1 className="page-title">Profile</h1>
      <p className="page-sub">Your name, condition and time zone. Dose times and check-in dates follow the zone you choose.</p>
      <div className="wrap">
        <Toast msg={sp.toast} />
        {sp.error === "fields" && <div className="toast toast--error">Enter your name and choose a condition and time zone.</div>}
        <article className="sheet">
          <header className="sheet-head">
            <div>
              <h2 className="section-title">Your details</h2>
              <p className="tiny">Used for dose timing, record identity and visit summaries.</p>
            </div>
          </header>
          <form action={updateProfile} className="form-grid sheet-form">
            <div className="field">
              <label htmlFor="displayName">Name</label>
              <input id="displayName" className="input" name="displayName" defaultValue={u.display_name} maxLength={80} required />
            </div>
            <div className="field">
              <label htmlFor="condition">Your thyroid condition</label>
              <select id="condition" className="input" name="condition" defaultValue={profile?.condition ?? "hypo"}>
                <option value="hypo">Hypothyroidism</option>
                <option value="hyper">Hyperthyroidism</option>
              </select>
              <span className="form-help">
                This is entered by you, not confirmed by a clinician.{profile?.condition_source === "patient" ? " Last saved as patient-entered." : ""}
              </span>
            </div>
            <div className="field">
              <label htmlFor="dateOfBirth">Date of birth</label>
              <input id="dateOfBirth" className="input" name="dateOfBirth" type="date" defaultValue={profile?.date_of_birth ?? ""} />
              <span className="form-help">Optional. Used only to make your record easier to identify.</span>
            </div>
            <div className="field">
              <label htmlFor="clinic">Treating clinic</label>
              <input id="clinic" className="input" name="clinic" defaultValue={profile?.clinic ?? ""} maxLength={120} placeholder="Optional" />
              <span className="form-help">Shown on your visit summary. You still choose which clinician sees your record.</span>
            </div>
            <div className="field">
              <label htmlFor="language">Language</label>
              <select id="language" className="input" name="language" defaultValue={profile?.language ?? "en"}>
                {Object.entries(LANGS).map(([code, name]) => (
                  <option key={code} value={code}>{name}</option>
                ))}
              </select>
              <span className="form-help">Check-in screens are available in German; more screens are being added.</span>
            </div>
            <div className="field">
              <label htmlFor="contactPref">Contact preference</label>
              <select id="contactPref" className="input" name="contactPref" defaultValue={profile?.contact_pref ?? "in_app"}>
                <option value="in_app">In-app only</option>
                <option value="email">Email</option>
              </select>
              <span className="form-help">Reminders appear in the app. Nothing is sent by push or email yet.</span>
            </div>
            <div className="field">
              <label htmlFor="timezone">Time zone</label>
              <TimezoneField id="timezone" defaultValue={profile?.timezone ?? "Europe/Berlin"} detect={false} />
              <span className="form-help">Dose times and check-in dates use this zone.</span>
            </div>
            <div className="form-actions">
              <button className="btn btn--primary" type="submit">
                Save profile
              </button>
            </div>
          </form>

          <section className="sheet-sec" aria-labelledby="account-heading">
            <div className="section-head">
              <div>
                <h2 id="account-heading" className="section-title">Account</h2>
                <p className="tiny">Who is signed in and the session controls.</p>
              </div>
            </div>
            <div className="row">
              <span className="avatar" aria-hidden="true">
                {u.display_name
                  .split(" ")
                  .map((w) => w[0])
                  .slice(0, 2)
                  .join("")}
              </span>
              <div className="t">
                <div className="l">{u.display_name}</div>
                <div className="s">{u.email}</div>
              </div>
            </div>
            <div className="spread sheet-account-actions">
              {env.demoMode ? (
                <Link className="link" href="/sign-in">
                  Switch account
                </Link>
              ) : (
                <span />
              )}
              <form action={signOut}>
                <button className="btn btn--secondary btn--small" type="submit">
                  Sign out
                </button>
              </form>
            </div>
          </section>
        </article>
      </div>
    </main>
  );
}
