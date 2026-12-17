import Link from "next/link";
import PrepareSlip from "@/components/PrepareSlip";
import Toast from "@/components/Toast";
import { createAppointmentAction } from "@/app/actions";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import { fmtDate, localDateIn, patientTimezone } from "@/lib/queries";
import { appointmentsForPatient, daysLeftLabel, grantStatus } from "@/lib/care";
import type { ShareGrantRow } from "@/lib/types";

type GrantRow = ShareGrantRow & { clinician: string };

const scopeText = (g: GrantRow) => {
  try {
    const s = JSON.parse(g.scope_json).scope as string[];
    return s
      .map((x) => (x === "summary" ? "summary" : x === "labs" ? "lab results" : x === "amend" ? "medication changes" : "original lab files"))
      .join(" · ");
  } catch {
    return "summary";
  }
};

const fmtVisit = (iso: string, tz: string) =>
  new Date(iso).toLocaleString("en-GB", {
    timeZone: tz,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

export default async function Prepare({
  searchParams,
}: {
  searchParams: Promise<{ toast?: string; error?: string; appt?: string }>;
}) {
  const u = await requirePatient();
  const sp = await searchParams;
  const tz = patientTimezone(u.id);
  const nowDate = new Date();
  const now = nowDate.toISOString();
  const grants = db
    .prepare(
      `SELECT g.*, c.display_name AS clinician FROM share_grants g JOIN users c ON c.id = g.clinician_id
       WHERE g.patient_id = ? ORDER BY g.id DESC`
    )
    .all(u.id) as GrantRow[];
  const active = grants.filter((g) => grantStatus(g) === "active");
  const appointments = appointmentsForPatient(u.id, 12);
  const upcoming = appointments.filter((a) => a.status === "scheduled" && a.scheduled_for >= now).reverse();
  const past = appointments.filter((a) => a.status !== "scheduled" || a.scheduled_for < now);
  const tomorrow = localDateIn(new Date(nowDate.getTime() + 864e5), tz);

  return (
    <main className="page">
      <header className="topbar">
        <Link className="back" href="/thyroid">
          ← Thyroid
        </Link>
        <span className="tiny">Prepare</span>
      </header>
      <h1 className="page-title">Prepare for your visit</h1>
      <p className="page-sub">One page your clinician can read in a minute. Choose what goes on it.</p>

      <div className="wrap wrap--read">
        <Toast msg={sp.toast} />
        {sp.error && (
          <div className="toast toast--error" role="alert">
            {sp.error}
          </div>
        )}

        <PrepareSlip name={u.display_name} />

        {appointments.some((a) => a.post_visit_note) && (
          <section className="card attention-card">
            <span className="card-title">Notes from your clinician</span>
            {appointments
              .filter((a) => a.post_visit_note)
              .slice(0, 3)
              .map((a) => (
                <div key={a.id} style={{ marginTop: 10 }}>
                  <div className="tiny">
                    {fmtVisit(a.scheduled_for, tz)}
                    {a.clinician ? ` · ${a.clinician}` : ""}
                  </div>
                  <p className="small" style={{ whiteSpace: "pre-wrap" }}>
                    {a.post_visit_note}
                  </p>
                </div>
              ))}
          </section>
        )}

        <section className="card">
          <span className="card-title">Visits</span>
          {upcoming.length === 0 && <div className="empty">No visit scheduled. Add one so the summary prints with its date.</div>}
          {upcoming.map((a) => (
            <div className="row" key={a.id} style={{ alignItems: "flex-start" }}>
              <div className="t">
                <div className="l">{fmtVisit(a.scheduled_for, tz)}</div>
                <div className="s">{a.clinician ? `With ${a.clinician}` : "No clinician selected"}</div>
                {a.patient_note && <div className="s">Your note: {a.patient_note}</div>}
                {a.post_visit_note && (
                  <div className="card attention-card" style={{ marginTop: 8 }}>
                    <span className="card-title">Note from your clinician</span>
                    <p className="small" style={{ whiteSpace: "pre-wrap" }}>
                      {a.post_visit_note}
                    </p>
                  </div>
                )}
              </div>
              <Link className="btn btn--secondary btn--small" href={`/prepare/preview?appt=${a.id}`}>
                Summary
              </Link>
            </div>
          ))}

          <form action={createAppointmentAction} className="form-grid" style={{ marginTop: 14 }}>
            <div className="field">
              <label htmlFor="appt-date">Visit date</label>
              <input id="appt-date" className="input" type="date" name="date" defaultValue={tomorrow} required />
            </div>
            <div className="field">
              <label htmlFor="appt-time">Time</label>
              <input id="appt-time" className="input" type="time" name="time" defaultValue="09:00" required />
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
              {active.length === 0 && <span className="form-help">Share your record with a clinician first to name them here.</span>}
            </div>
            <div className="field">
              <label htmlFor="appt-note">What you want to cover (optional)</label>
              <input id="appt-note" className="input" name="note" maxLength={500} placeholder="Ask about the morning fatigue" />
            </div>
            <button className="btn btn--primary" type="submit">
              Add visit
            </button>
          </form>

          {past.length > 0 && (
            <details className="card safety" style={{ marginTop: 12 }}>
              <summary className="card-title">Past visits ({past.length})</summary>
              {past.map((a) => (
                <div className="row" key={a.id} style={{ alignItems: "flex-start" }}>
                  <div className="t">
                    <div className="l">{fmtVisit(a.scheduled_for, tz)}</div>
                    <div className="s">
                      {a.status === "completed" ? "Completed" : "Scheduled"} · {a.clinician ?? "No clinician"}
                    </div>
                    {a.post_visit_note && <div className="s">{a.post_visit_note}</div>}
                  </div>
                </div>
              ))}
            </details>
          )}
        </section>

        <section className="slip-share">
          <h2 className="sheet-title">Shared access</h2>
          {active.length ? (
            <ul className="slip-grants">
              {active.map((g) => (
                <li className="slip-grant" key={g.id}>
                  <b>{g.clinician}</b>
                  <span>
                    {scopeText(g)} · until {fmtDate(g.expires_at)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="slip-empty">Not shared with anyone yet. A grant covers one clinician and expires on its own.</p>
          )}
          <Link className="link" href="/prepare/share">
            Manage shared access →
          </Link>
        </section>

        <p className="tiny">Signed in as {u.display_name}. Built from your own records.</p>
      </div>
    </main>
  );
}
