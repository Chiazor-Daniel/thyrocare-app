import { redirect } from "next/navigation";
import { completeSetup } from "@/app/actions";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import type { PatientProfileRow } from "@/lib/types";
import { env } from "@/lib/env";

export default async function Setup({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const u = await requirePatient();
  const sp = await searchParams;
  const profile = db.prepare("SELECT * FROM patient_profiles WHERE user_id = ?").get(u.id) as PatientProfileRow | undefined;
  if (profile?.setup_complete) redirect("/thyroid");

  return (
    <main className="page" style={{ maxWidth: 560, margin: "0 auto", width: "100%" }}>
      <header className="topbar">
        <div className="brand">ThyroCare</div>
      </header>
      <h1 className="page-title">Set up your record</h1>
      <p className="page-sub">Hi {u.display_name.split(" ")[0]}. Two choices and your consent, then you can start.</p>
      <div className="wrap">
        {sp.error === "consent" && <div className="toast toast--error">Consent is required to continue.</div>}
        {sp.error === "fields" && <div className="toast toast--error">Choose a condition and time zone.</div>}
        <form action={completeSetup} className="card form-grid">
          <div className="field">
            <label htmlFor="condition">Your thyroid condition</label>
            <select id="condition" className="input" name="condition" defaultValue={profile?.condition ?? ""} required>
              <option value="" disabled>
                Select one
              </option>
              <option value="hypo">Hypothyroidism</option>
              <option value="hyper">Hyperthyroidism</option>
            </select>
            <span className="form-help">This is entered by you, not confirmed by a clinician.</span>
          </div>
          <div className="field">
            <label htmlFor="timezone">Time zone</label>
            <select id="timezone" className="input" name="timezone" defaultValue={profile?.timezone ?? "Africa/Lagos"}>
              <option value="Africa/Lagos">Africa/Lagos (WAT)</option>
              <option value="Europe/London">Europe/London</option>
              <option value="America/New_York">America/New_York</option>
            </select>
            <span className="form-help">Dose times and check-in dates use this zone.</span>
          </div>
          <details className="fold-optional">
            <summary className="link">More details (optional)</summary>
            <div className="form-grid" style={{ marginTop: 10 }}>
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
            <label htmlFor="contactPref">Contact preference</label>
            <select id="contactPref" className="input" name="contactPref" defaultValue={profile?.contact_pref ?? "in_app"}>
              <option value="in_app">In-app only</option>
              <option value="email">Email</option>
            </select>
            <span className="form-help">Reminders appear in the app. Nothing is sent by push or email in this demo.</span>
          </div>
            </div>
          </details>
          <label className="check">
            <input type="checkbox" name="consent" value="on" />
            <span>
              {env.demoMode ? "I understand this is a demo with synthetic data, and I consent to recording symptoms, doses and lab reports here." : "I understand ThyroCare records what I enter and is not a medical device, and I consent to recording my symptoms, doses and lab reports here."}
            </span>
          </label>
          <button className="btn btn--primary btn--block" type="submit">
            Finish setup
          </button>
        </form>
      </div>
    </main>
  );
}
