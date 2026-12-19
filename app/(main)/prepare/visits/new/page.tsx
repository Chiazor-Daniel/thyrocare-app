import Link from "next/link";
import { createAppointmentAction } from "@/app/actions";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import { grantStatus, daysLeftLabel } from "@/lib/care";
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
    <main className="page" style={{ maxWidth: 560, margin: "0 auto", width: "100%" }}>
      <header className="topbar">
        <Link className="back" href="/prepare/visits">← Visits</Link>
        <span className="tiny">New visit</span>
      </header>
      <h1 className="page-title">Add a visit</h1>
      <p className="page-sub">Only the date is required. Naming a clinician helps link the summary to the right person.</p>
      <div className="wrap">
        {sp.error && <div className="toast toast--error" role="alert">{sp.error}</div>}
        <form action={createAppointmentAction} className="sheet form-grid">
          <div className="field">
            <label htmlFor="appt-date">Visit date</label>
            <input id="appt-date" className="input" type="date" name="date" min={today} defaultValue={tomorrow} required />
          </div>
          <div className="field">
            <label htmlFor="appt-time">Time</label>
            <input id="appt-time" className="input" type="time" name="time" defaultValue="09:00" required />
            <span className="form-help">Uses your profile time zone ({tz}).</span>
          </div>
          <div className="field">
            <label htmlFor="appt-clinician">With</label>
            <select id="appt-clinician" className="input" name="clinician" defaultValue="">
              <option value="">No clinician selected</option>
              {active.map((g) => (
                <option key={g.id} value={g.clinician_id}>
                  {g.clinician} ({daysLeftLabel(g.expires_at)})
                </option>
              ))}
            </select>
            {active.length === 0 && (
              <span className="form-help">
                No clinician currently has access. You can still save the visit, or <Link className="link link--inline" href="/care/access/new">share your record</Link> first.
              </span>
            )}
          </div>
          <div className="field">
            <label htmlFor="appt-note">What you want to cover (optional)</label>
            <input id="appt-note" className="input" name="note" maxLength={500} placeholder="Ask about the morning fatigue" />
          </div>
          <div className="form-actions">
            <button className="btn btn--primary" type="submit">Add visit</button>
            <Link className="btn btn--ghost" href="/prepare/visits">Cancel</Link>
          </div>
        </form>
      </div>
    </main>
  );
}
