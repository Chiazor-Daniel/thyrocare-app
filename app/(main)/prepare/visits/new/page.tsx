import Link from "next/link";
import { createAppointmentAction } from "@/app/actions";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import { grantStatus } from "@/lib/care";
import { localDateIn, patientTimezone } from "@/lib/queries";
import type { ShareGrantRow } from "@/lib/types";

type GrantRow = ShareGrantRow & { clinician: string };

export default async function NewVisit({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const u = await requirePatient();
  const sp = await searchParams;
  const tz = patientTimezone(u.id);
  const now = new Date();
  const today = localDateIn(now, tz);
  const tomorrow = localDateIn(new Date(now.getTime() + 864e5), tz);
  const grants = db
    .prepare(
      `SELECT g.*, c.display_name AS clinician FROM share_grants g JOIN users c ON c.id = g.clinician_id
       WHERE g.patient_id = ? ORDER BY g.id DESC`
    )
    .all(u.id) as GrantRow[];
  const active = grants.filter((g) => grantStatus(g) === "active");

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <Link className="back" href="/prepare">← Visits</Link>
          <h1 className="page-title">Add a visit</h1>
        </div>
      </header>
      <div className="wrap wrap--read wrap--form">
        {sp.error && <div className="toast toast--error" role="alert">{sp.error}</div>}
        <form action={createAppointmentAction} className="form-flow">
          <div className="field">
            <label htmlFor="appt-date">Date</label>
            <input id="appt-date" className="input" type="date" name="date" min={today} defaultValue={tomorrow} required />
          </div>
          <div className="field">
            <label htmlFor="appt-time">Time</label>
            <input id="appt-time" className="input" type="time" name="time" defaultValue="09:00" required />
          </div>
          <div className="field">
            <label htmlFor="appt-clinician">With</label>
            <select id="appt-clinician" className="input" name="clinician" defaultValue={active[0]?.clinician_id ?? ""}>
              <option value="">Someone not on ThyroCare</option>
              {active.map((g) => (
                <option key={g.id} value={g.clinician_id}>
                  {g.clinician}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="appt-note">What do you want to ask? <span className="muted">(optional)</span></label>
            <textarea id="appt-note" className="input" name="note" rows={3} maxLength={500} placeholder="Why am I still tired in the mornings?" />
          </div>
          <button className="btn btn--primary btn--block" type="submit">Add visit</button>
        </form>
      </div>
    </main>
  );
}
