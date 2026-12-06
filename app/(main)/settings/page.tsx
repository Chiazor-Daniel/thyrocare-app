import Link from "next/link";
import { updateProfile } from "@/app/actions";
import Toast from "@/components/Toast";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import type { PatientProfileRow } from "@/lib/types";

export default async function Settings({ searchParams }: { searchParams: Promise<{ toast?: string; error?: string }> }) {
  const u = await requirePatient();
  const sp = await searchParams;
  const profile = db.prepare("SELECT * FROM patient_profiles WHERE user_id = ?").get(u.id) as PatientProfileRow | undefined;

  return (
    <main className="page" style={{ maxWidth: 560, margin: "0 auto", width: "100%" }}>
      <header className="topbar">
        <div>
          <div className="brand">ThyroCare</div>
          <div className="who">{u.email}</div>
        </div>
        <Link className="btn btn--ghost" href="/thyroid">
          Back
        </Link>
      </header>
      <h1 className="page-title">Profile</h1>
      <p className="page-sub">Your name, condition and time zone. Dose times and check-in dates follow the zone you choose.</p>
      <div className="wrap">
        <Toast msg={sp.toast} />
        {sp.error === "fields" && <div className="toast">Enter your name and choose a condition and time zone.</div>}
        <form action={updateProfile} className="card form-grid">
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
          <button className="btn btn--primary btn--block" type="submit">
            Save profile
          </button>
        </form>
      </div>
    </main>
  );
}
