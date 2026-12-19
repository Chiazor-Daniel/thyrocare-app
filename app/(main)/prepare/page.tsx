import Link from "next/link";
import PrepareSlip from "@/components/PrepareSlip";
import Toast from "@/components/Toast";
import { requirePatient } from "@/lib/session";
import { nextAppointmentForPatient } from "@/lib/care";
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

export default async function Prepare({
  searchParams,
}: {
  searchParams: Promise<{ toast?: string; error?: string }>;
}) {
  const u = await requirePatient();
  const sp = await searchParams;
  const tz = patientTimezone(u.id);
  const nextVisit = nextAppointmentForPatient(u.id);

  return (
    <main className="page">
      <header className="topbar">
        <Link className="back" href="/thyroid">← Thyroid</Link>
        <span className="tiny">Prepare</span>
      </header>
      <h1 className="page-title">Prepare for your visit</h1>
      <p className="page-sub">Build one page your clinician can read in a minute. Choose the period and what goes on it.</p>

      <div className="wrap wrap--read">
        <Toast msg={sp.toast} />
        {sp.error && <div className="toast toast--error" role="alert">{sp.error}</div>}

        <PrepareSlip
          name={u.display_name}
          nextVisit={
            nextVisit
              ? {
                  dateLabel: fmtVisit(nextVisit.scheduled_for, tz),
                  clinician: nextVisit.clinician,
                  note: nextVisit.patient_note,
                  summaryHref: `/prepare/preview?appt=${nextVisit.id}`,
                }
              : undefined
          }
        />

        <p className="small muted page-footnote">
          Need to change who can see your record? <Link className="link link--inline" href="/care/access">Manage shared access</Link>.
        </p>
      </div>
    </main>
  );
}
