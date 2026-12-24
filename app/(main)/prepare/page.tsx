import Link from "next/link";
import CareNav from "@/components/CareNav";
import PrepareSlip from "@/components/PrepareSlip";
import Toast from "@/components/Toast";
import { requirePatient } from "@/lib/session";
import { appointmentsForPatient, unreadMessages } from "@/lib/care";
import { patientTimezone } from "@/lib/queries";
import { fmtClock, fmtFullDate, when } from "@/lib/when";

export default async function Visits({ searchParams }: { searchParams: Promise<{ toast?: string; error?: string }> }) {
  const u = await requirePatient();
  const sp = await searchParams;
  const tz = patientTimezone(u.id);
  const now = new Date().toISOString();
  const visits = appointmentsForPatient(u.id, 30);
  const upcoming = visits.filter((a) => a.status === "scheduled" && a.scheduled_for >= now).sort((a, b) => a.scheduled_for.localeCompare(b.scheduled_for));
  const past = visits.filter((a) => a.status !== "scheduled" || a.scheduled_for < now);

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Visits</h1>
          <p className="page-sub">Walk in with one page your clinician can read in a minute.</p>
        </div>
        <Link className="btn btn--secondary btn--small btn--inline" href="/prepare/visits/new">Add a visit</Link>
      </header>
      <div className="wrap wrap--read">
        <CareNav messages={unreadMessages(u.id)} />
        <Toast msg={sp.toast} />
        {sp.error && <div className="toast toast--error" role="alert">{sp.error}</div>}

        {upcoming.map((a, i) => (
          <article className="visit" key={a.id}>
            <div className="visit-day" aria-hidden="true">
              <b>{when(a.scheduled_for, tz, { day: "numeric" })}</b>
              <span>{when(a.scheduled_for, tz, { month: "short" })}</span>
            </div>
            <div className="visit-main">
              <h2>{when(a.scheduled_for, tz, { weekday: "long" })}, {fmtClock(a.scheduled_for, tz)}</h2>
              <p>{a.clinician ? `With ${a.clinician}` : "No clinician named"}</p>
              {a.patient_note && <p className="visit-ask">{a.patient_note}</p>}
            </div>
            <Link className={`btn btn--small ${i === 0 ? "btn--primary" : "btn--secondary"}`} href={`/prepare/preview?appt=${a.id}`}>Open summary</Link>
          </article>
        ))}

        <section aria-labelledby="build-heading" className="wrap--form">
          <h2 id="build-heading" className="section-title">{upcoming.length ? "Build a different summary" : "Build a summary"}</h2>
          <PrepareSlip />
        </section>

        {past.length > 0 && (
          <section aria-labelledby="past-heading">
            <h2 id="past-heading" className="section-title">Past visits</h2>
            {past.map((a) => (
              <div className="row row--top" key={a.id}>
                <div className="t">
                  <div className="l">{fmtFullDate(a.scheduled_for, tz)}{a.clinician ? `, ${a.clinician}` : ""}</div>
                  {a.post_visit_note ? <p className="visit-ask">{a.post_visit_note}</p> : <div className="s">{a.status === "cancelled" ? "Cancelled" : "No note from your clinician yet"}</div>}
                </div>
                <Link className="btn btn--ghost" href={`/prepare/preview?appt=${a.id}`}>Summary</Link>
              </div>
            ))}
          </section>
        )}
      </div>
    </main>
  );
}
