import TimezoneField from "@/components/TimezoneField";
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
    <main className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Hi {u.display_name.split(" ")[0]}</h1>
          <p className="page-sub">Two answers and you can start.</p>
        </div>
      </header>
      <div className="wrap wrap--read wrap--form">
        {sp.error === "consent" && <div className="toast toast--error" role="alert">Your consent is needed to continue.</div>}
        {sp.error === "fields" && <div className="toast toast--error" role="alert">Choose a condition and time zone.</div>}
        <form action={completeSetup} className="form-flow">
          <fieldset className="choice-set">
            <legend>Which condition do you have?</legend>
            <div className="chips">
              {[["hypo", "Hypothyroidism"], ["hyper", "Hyperthyroidism"]].map(([v, label]) => (
                <label className="chip-btn chip-radio" key={v}>
                  <input type="radio" name="condition" value={v} defaultChecked={profile?.condition === v} required />
                  {label}
                </label>
              ))}
            </div>
            <p className="form-help" style={{ marginTop: 8 }}>Hypo is underactive, hyper is overactive. You can change this later.</p>
          </fieldset>
          <div className="field">
            <label htmlFor="timezone">Time zone</label>
            <TimezoneField id="timezone" defaultValue={profile?.timezone ?? "Europe/Berlin"} detect={true} />
          </div>
          <input type="hidden" name="contactPref" value="in_app" />
          <label className="check">
            <input type="checkbox" name="consent" value="on" required />
            <span>
              I agree that ThyroCare stores the symptoms, doses and lab reports I enter. It is not a medical device
              {env.demoMode ? ", and this is a demo, so I will not enter real health data." : "."}
            </span>
          </label>
          <button className="btn btn--primary btn--block" type="submit">Start my record</button>
        </form>
      </div>
    </main>
  );
}
