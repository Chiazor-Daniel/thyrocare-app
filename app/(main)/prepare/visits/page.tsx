import Link from "next/link";
import Toast from "@/components/Toast";
import { requirePatient } from "@/lib/session";
import { appointmentsForPatient } from "@/lib/care";
import { patientTimezone } from "@/lib/queries";

const fmtVisit = (iso: string, tz: string) =>
  new Date(iso).toLocaleString("en-GB", {
    timeZone: tz,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

export default async function Visits({
  searchParams,
}: {
  searchParams: Promise<{ toast?: string; error?: string }>;
}) {
  const u = await requirePatient();
  const sp = await searchParams;
  const tz = patientTimezone(u.id);
  const now = new Date().toISOString();
  const appointments = appointmentsForPatient(u.id, 30);
  const upcoming = appointments.filter((a) => a.status === "scheduled" && a.scheduled_for >= now).reverse();
  const past = appointments.filter((a) => a.status !== "scheduled" || a.scheduled_for < now);

  return (
    <main className="page">
      <header className="topbar">
        <Link className="back" href="/prepare">← Prepare</Link>
      </header>
      <h1 className="page-title">Visits</h1>
      <p className="page-sub">Appointments you plan to discuss and notes your clinician left afterwards.</p>
      <div className="wrap wrap--read wrap--aside">
        <Toast msg={sp.toast} />
        {sp.error && <div className="toast toast--error" role="alert">{sp.error}</div>}
        <article className="sheet">
          <header className="sheet-head">
            <div>
              <h2 className="section-title">Appointments</h2>
              <p className="tiny">Plan upcoming visits and keep clinician notes together.</p>
            </div>
            <Link className="btn btn--primary btn--small" href="/prepare/visits/new">Add a visit</Link>
          </header>

          <section className="sheet-sec" aria-labelledby="upcoming-visits-heading">
            <div className="section-head">
              <div>
                <h2 id="upcoming-visits-heading" className="section-title">Upcoming</h2>
                <p className="tiny">Add the date and clinician so the summary prints with its context.</p>
              </div>
              <span className="count-badge">{upcoming.length}</span>
            </div>
            {upcoming.length === 0 ? (
              <p className="empty-state small muted">No upcoming visit yet. Use Add a visit to schedule one.</p>
            ) : (
              upcoming.map((a) => (
                <div className="visit-row" key={a.id}>
                  <div className="t">
                    <p className="visit-date">{fmtVisit(a.scheduled_for, tz)}</p>
                    <p className="tiny">{a.clinician ? `With ${a.clinician}` : "No clinician selected"}</p>
                    {a.patient_note && <p className="small">Your note: {a.patient_note}</p>}
                  </div>
                  <Link className="btn btn--secondary btn--small" href={`/prepare/preview?appt=${a.id}`}>Open summary</Link>
                </div>
              ))
            )}
          </section>

          <section className="sheet-sec" aria-labelledby="past-visits-heading">
            <div className="section-head">
              <div>
                <h2 id="past-visits-heading" className="section-title">Past visits</h2>
                <p className="tiny">Completed appointments and clinician notes.</p>
              </div>
              <span className="count-badge">{past.length}</span>
            </div>
            {past.length === 0 ? (
              <p className="empty-state small muted">No past visits yet.</p>
            ) : (
              past.map((a) => (
                <div className="visit-row visit-row--past" key={a.id}>
                  <div className="t">
                    <p className="visit-date">{fmtVisit(a.scheduled_for, tz)}</p>
                    <p className="tiny">
                      {a.status === "completed" ? "Completed" : a.status === "cancelled" ? "Cancelled" : "Past"} · {a.clinician ?? "No clinician"}
                    </p>
                    {a.patient_note && <p className="small">Your note: {a.patient_note}</p>}
                    {a.post_visit_note && (
                      <blockquote className="visit-note">
                        <span className="field-label">Note from your clinician</span>
                        <p>{a.post_visit_note}</p>
                      </blockquote>
                    )}
                  </div>
                  <Link className="btn btn--ghost btn--small" href={`/prepare/preview?appt=${a.id}`}>Summary</Link>
                </div>
              ))
            )}
          </section>
        </article>
        <aside className="aside" aria-label="About visits">
          <div className="aside-block">
            <h2>Before a visit</h2>
            <p>Build a one-page summary of your check-ins, doses and labs to hand to your clinician.</p>
            <Link className="btn btn--secondary btn--small" href="/prepare">Prepare a summary</Link>
          </div>
          <div className="aside-block">
            <h2>Notes from your clinician</h2>
            <p>If a clinician you share with leaves a note after a visit, it appears under that visit.</p>
          </div>
        </aside>
      </div>
    </main>
  );
}
