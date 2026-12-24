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

  const emailOn = Boolean(env.resendApiKey && env.notifyFrom) || Boolean(env.notifyWebhookUrl);
  return (
    <main className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Account</h1>
          <p className="page-sub">{u.email}</p>
        </div>
      </header>
      <div className="wrap wrap--read wrap--form">
        <Toast msg={sp.toast} />
        {sp.error === "fields" && <div className="toast toast--error" role="alert">Enter your name and choose a condition and time zone.</div>}
        <form action={updateProfile} className="form-flow">
          <div className="field">
            <label htmlFor="displayName">Name</label>
            <input id="displayName" className="input" name="displayName" defaultValue={u.display_name} maxLength={80} autoComplete="name" required />
          </div>
          <fieldset className="choice-set">
            <legend>Thyroid condition</legend>
            <div className="chips">
              {[["hypo", "Hypothyroidism"], ["hyper", "Hyperthyroidism"]].map(([v, label]) => (
                <label className="chip-btn chip-radio" key={v}>
                  <input type="radio" name="condition" value={v} defaultChecked={(profile?.condition ?? "hypo") === v} />
                  {label}
                </label>
              ))}
            </div>
            <p className="form-help" style={{ marginTop: 8 }}>Decides which symptoms a check-in offers first.</p>
          </fieldset>
          <div className="field">
            <label htmlFor="timezone">Time zone</label>
            <TimezoneField id="timezone" defaultValue={profile?.timezone ?? "Europe/Berlin"} detect={false} />
          </div>
          <div className="field">
            <label htmlFor="language">Language <span className="muted">(check-in only for now)</span></label>
            <select id="language" className="input" name="language" defaultValue={profile?.language ?? "en"}>
              {Object.entries(LANGS).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
          </div>
          <details className="fold">
            <summary>Optional details</summary>
            <div className="form-flow" style={{ paddingBottom: 18 }}>
              <div className="field">
                <label htmlFor="dateOfBirth">Date of birth</label>
                <input id="dateOfBirth" className="input" name="dateOfBirth" type="date" defaultValue={profile?.date_of_birth ?? ""} autoComplete="bday" />
              </div>
              <div className="field">
                <label htmlFor="clinic">Treating clinic</label>
                <input id="clinic" className="input" name="clinic" defaultValue={profile?.clinic ?? ""} maxLength={120} autoComplete="organization" />
              </div>
            </div>
          </details>
          {emailOn ? (
            <div className="field">
              <label htmlFor="contactPref">Send notices</label>
              <select id="contactPref" className="input" name="contactPref" defaultValue={profile?.contact_pref ?? "in_app"}>
                <option value="in_app">In the app</option>
                <option value="email">In the app and by email</option>
              </select>
            </div>
          ) : (
            // Offering email while nothing can send it would be a promise the app cannot keep.
            <input type="hidden" name="contactPref" value={profile?.contact_pref ?? "in_app"} />
          )}
          <button className="btn btn--primary btn--block" type="submit">Save changes</button>
        </form>
        <div className="row-actions account-actions">
          <form action={signOut}><button className="btn btn--secondary btn--small" type="submit">Sign out</button></form>
          {env.demoMode && <Link className="btn btn--ghost" href="/sign-in?demo=1">Switch demo account</Link>}
        </div>
      </div>
    </main>
  );
}
