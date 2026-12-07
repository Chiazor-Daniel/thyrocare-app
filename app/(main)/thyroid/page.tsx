import Link from "next/link";
import ThyroidBust from "@/components/ThyroidBust";
import Toast from "@/components/Toast";
import StartCheckIn from "@/components/StartCheckIn";
import NextDose from "@/components/NextDose";
import { logDose } from "@/app/actions";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import { ensureDoseToday, fmtDate, fmtTime, getDoseToday, getMedication, latestResult, localDateIn, patientTimezone } from "@/lib/queries";
import { displayStatus } from "@/lib/rules";
import { nextDoseAt } from "@/lib/schedule";
import StatusPill from "@/components/StatusPill";

export default async function Thyroid({ searchParams }: { searchParams: Promise<{ toast?: string }> }) {
  const u = await requirePatient();
  const sp = await searchParams;
  const med = getMedication(u.id);
  ensureDoseToday(u.id);
  const dose = getDoseToday(u.id);
  const tsh = latestResult(u.id, "TSH");
  const pendingTsh = latestResult(u.id, "TSH", false);
  const status = dose?.response_status ?? "unanswered";
  const pillStatus = dose ? displayStatus(status, dose.scheduled_at) : status;
  const time = med ? fmtTime(JSON.parse(med.times_json)[0]) : "";
  const profile = db.prepare("SELECT condition FROM patient_profiles WHERE user_id = ?").get(u.id) as { condition?: string };
  const condition = profile?.condition === "hyper" ? "hyper" : "hypo";
  const tz = patientTimezone(u.id);
  const next = med ? nextDoseAt(JSON.parse(med.times_json) as string[], tz) : null;
  const nextTomorrow = next ? localDateIn(next.at, tz) !== localDateIn(new Date(), tz) : false;

  return (
    <main className="page page--screen">
      <div className="screen">
        <ThyroidBust waiting={status === "unanswered"} bloom={sp.toast === "Check-in saved to your journal"} />
        <section className="panel">
          <Toast msg={sp.toast} />
          <header className="thy-head">
            <div className="brand">ThyroCare</div>
            <Link className="info" href="/settings" aria-label="Profile settings">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
                <circle cx="16" cy="7" r="2.2" />
                <circle cx="8" cy="17" r="2.2" />
              </svg>
            </Link>
          </header>

          <h1>Your thyroid</h1>

          <p className="caption">
            <span className="when-rest">Tap the illustration to focus</span>
            <span className="when-focus">Tap to return</span>
          </p>

          <div className="today-card">
          <div className="rows">
            <div className="today-label">Today</div>
            <Link className="row" href="/medications">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
                <path d="M7.05 16.95a4 4 0 0 1 0-5.66l4.24-4.24a4 4 0 0 1 5.66 5.66l-4.24 4.24a4 4 0 0 1-5.66 0Z" />
                <path d="M9.2 9.2l5.6 5.6" />
              </svg>
              <div className="t">
                <div className="l">{med ? med.name : "Add your medication"}</div>
                <div className="s">
                  <StatusPill status={pillStatus} />
                  {next && (
                    <NextDose
                      target={next.at.toISOString()}
                      hhmm={next.hhmm}
                      tomorrow={nextTomorrow}
                      quiet={next.quiet}
                      initialMinutes={next.minutesUntil}
                    />
                  )}
                </div>
              </div>
              <div className="v">{time || "—"}</div>
            </Link>

            {med && dose && (
              <form action={logDose} className="dose" aria-label="Record dose response">
                <input type="hidden" name="eventId" value={dose.id} />
                <div className="seg">
                  {["taken", "delayed", "skipped", "missed"].map((s) => (
                    <button key={s} name="status" value={s} aria-pressed={dose.response_status === s} style={{ textTransform: "capitalize" }}>
                      {s}
                    </button>
                  ))}
                </div>
              </form>
            )}

            <Link className="row row--labs" href="/records?tab=labs">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9.5 3.5h5M10.5 3.5V9L5.8 17a2 2 0 0 0 1.7 3h9a2 2 0 0 0 1.7-3L13.5 9V3.5" />
              </svg>
              <div className="t">
                <div className="l">Latest TSH</div>
                <div className="s">
                  {tsh
                    ? `Sample: ${fmtDate(tsh.sample_date)} · confirmed`
                    : pendingTsh
                      ? "Needs review — open the report"
                      : "No lab report yet · add one"}
                </div>
              </div>
              <div className="v">{tsh ? `${tsh.value_text} ${tsh.unit}` : pendingTsh ? `${pendingTsh.value_text} ${pendingTsh.unit}` : "—"}</div>
            </Link>
          </div>

          <StartCheckIn condition={condition} medication={med?.name ?? null} />

          {pendingTsh && (
            <Link className="attention" href="/records?tab=labs">
              <span className="attention-label">Needs your attention</span>
              <span className="attention-body">Review lab values from {fmtDate(pendingTsh.sample_date)}</span>
            </Link>
          )}

          <Link className="more" href="/prepare">
            Prepare for your visit
            <span className="arrow" aria-hidden="true">
              →
            </span>
          </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
