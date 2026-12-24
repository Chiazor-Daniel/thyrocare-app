import Link from "next/link";
import ThyroidBust from "@/components/ThyroidBust";
import Toast from "@/components/Toast";
import NextDose from "@/components/NextDose";
import ReminderBell from "@/components/ReminderBell";
import { snoozeView } from "@/lib/schedule";
import { logDose, snoozeDose } from "@/app/actions";
import { fmtClock } from "@/lib/when";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import { ensureDoseToday, fmtDate, getDoseToday, getMedication, labTrends, latestResult, pendingResult, localDateIn, patientTimezone } from "@/lib/queries";
import { displayStatus } from "@/lib/rules";
import { daysUntil, nextAppointmentForPatient, unreadMessages } from "@/lib/care";
import { nextDoseAt } from "@/lib/schedule";
import StatusPill from "@/components/StatusPill";
import RangeBar from "@/components/RangeBar";
import DoseStrip from "@/components/DoseStrip";
import NotificationBell from "@/components/NotificationBell";
import { unreadNonMessageNotificationCount } from "@/lib/notify";
import DoseResponse from "@/components/DoseResponse";
import { firstRunSteps } from "@/lib/firstRun";

export default async function Thyroid({ searchParams }: { searchParams: Promise<{ toast?: string }> }) {
  const u = await requirePatient();
  const sp = await searchParams;
  const med = getMedication(u.id);
  ensureDoseToday(u.id);
  const dose = getDoseToday(u.id);
  const tsh = latestResult(u.id, "TSH");
  const pendingTsh = pendingResult(u.id, "TSH");
  const status = dose?.response_status ?? "unanswered";
  const pillStatus = dose ? displayStatus(status, dose.scheduled_at) : status;
  const time = med ? (JSON.parse(med.times_json) as string[])[0]! : "";
  const tz = patientTimezone(u.id);
  const next = med ? nextDoseAt(JSON.parse(med.times_json) as string[], tz) : null;
  const nextTomorrow = next ? localDateIn(next.at, tz) !== localDateIn(new Date(), tz) : false;
  const unread = unreadMessages(u.id);
  const updates = unreadNonMessageNotificationCount(u.id);
  const firstRun = firstRunSteps(u.id);
  // Who can actually open this record right now, and the visit the summary is for.
  const team = db
    .prepare(
      `SELECT g.expires_at, u.display_name FROM share_grants g JOIN users u ON u.id = g.clinician_id
       WHERE g.patient_id = ? AND g.revoked_at IS NULL ORDER BY g.id DESC LIMIT 1`
    )
    .get(u.id) as { expires_at: string; display_name: string } | undefined;
  const teamDays = team ? daysUntil(team.expires_at) : null;
  const nextVisit = nextAppointmentForPatient(u.id);
  const due = Boolean(dose) && pillStatus === "unanswered";
  const today = localDateIn(new Date(), tz);
  const checkedIn = Boolean(db.prepare("SELECT 1 FROM symptom_entries WHERE patient_id = ? AND local_date = ?").get(u.id, today));
  const trend = labTrends(u.id).find((t) => t.code === "TSH");
  const last = trend?.points.at(-1);
  const before = trend?.points.at(-2);
  const week = db
    .prepare("SELECT response_status, scheduled_at FROM dose_events WHERE patient_id = ? AND scheduled_at <= ? ORDER BY scheduled_at DESC LIMIT 14")
    .all(u.id, new Date().toISOString()) as { response_status: string; scheduled_at: string }[];
  const firstStep = firstRun.find((s) => !s.done);
  // A newer unconfirmed sample must not be replaced silently by an older confirmed value.
  const pendingIsLatest = pendingTsh !== undefined && (!tsh || pendingTsh.sample_date >= tsh.sample_date);
  const labsHref = pendingTsh && pendingIsLatest
    ? `/records/labs/${pendingTsh.report_id}`
    : tsh
      ? "/records?tab=labs"
      : pendingTsh
        ? `/records/labs/${pendingTsh.report_id}`
        : "/records?tab=labs";

  return (
    <main className="page page--screen">
      <div className="screen">
        <ThyroidBust waiting={status === "unanswered"} bloom={sp.toast === "Check-in saved"} />
        <section className="panel">
          <Toast msg={sp.toast} />
          <header className="thy-head">
            <div className="brand">ThyroCare</div>
            <div className="thy-head-actions">
            <NotificationBell href="/care/updates" count={updates} className="bell--inline" />
            <Link className="info" href="/settings" aria-label="Profile settings">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
                <circle cx="16" cy="7" r="2.2" />
                <circle cx="8" cy="17" r="2.2" />
              </svg>
            </Link>
            </div>
          </header>

          <h1>Hello, {u.display_name.split(" ")[0]}</h1>

          <p className="caption">
            <span className="when-rest">Tap the illustration to focus</span>
            <span className="when-focus">Tap to return</span>
          </p>

          <div className="today-card">
          <div className="rows">
            <div className="row row--dose">
              <Link className="row-main" href="/medications">
                <div className="t">
                  <div className="l">{med ? `${med.name} ${med.dose_value} ${med.dose_unit}` : "Add your medication"}</div>
                  <div className="s">
                    {!med && <span className="muted">Then your daily dose appears here</span>}
                    {med && dose && pillStatus !== "unanswered" && pillStatus !== "scheduled" && (
                      <>
                        <StatusPill status={pillStatus} />
                        {dose.responded_at && <span>answered {fmtClock(dose.responded_at, tz)}</span>}
                      </>
                    )}
                    {due && <span className="dose-due">Due since {time}</span>}
                    {med && pillStatus === "scheduled" && next && (
                      <NextDose target={next.at.toISOString()} hhmm={time} tomorrow={nextTomorrow} quiet={next.quiet} initialMinutes={next.minutesUntil} />
                    )}
                  </div>
                </div>
              </Link>
              {med && dose && dose.response_status === "unanswered" && (
                <ReminderBell eventId={dose.id} action={snoozeDose} time={time} due={due} {...snoozeView(dose.snoozed_until, tz)} />
              )}
              {med && dose && (
                <DoseResponse
                  eventId={dose.id}
                  current={dose.response_status}
                  recordedAt={dose.responded_at ? fmtClock(dose.responded_at, tz) : null}
                  action={logDose}
                  due={due}
                />
              )}
            </div>
          </div>

          <Link className={due || checkedIn ? "cta cta--quiet" : "cta"} href="/check-in">{checkedIn ? "Check in again" : "Start check-in"}</Link>

          {pendingTsh ? (
            <Link className="nudge" href={`/records/labs/${pendingTsh.report_id}`}>
              Check your lab values from {fmtDate(pendingTsh.sample_date)}
            </Link>
          ) : unread > 0 ? (
            <Link className="nudge" href="/care/messages">
              {unread === 1 ? "You have a new message" : `You have ${unread} new messages`}
            </Link>
          ) : firstStep ? (
            <Link className="nudge" href="/start">
              {/* The first two steps are already the card's own content, so name the list instead. */}
              {["medication", "checkin"].includes(firstStep.key)
                ? `Getting started: ${firstRun.filter((s) => s.done).length} of ${firstRun.length} done`
                : `Next step: ${firstStep.title.toLowerCase()}`}
            </Link>
          ) : null}

          <section className="glance" aria-label="At a glance">
            <Link className="glance-row" href={labsHref}>
              <span className="glance-k">TSH</span>
              {last && trend ? (
                <>
                  <span className="glance-v">{last.valueText} <small>{trend.unit}</small></span>
                  <RangeBar value={last.value} low={trend.refLow} high={trend.refHigh} />
                  <span className="glance-n">{fmtDate(last.date)}{before ? ` · was ${before.valueText}` : ""}</span>
                </>
              ) : (
                <span className="glance-n">Add your first lab result</span>
              )}
            </Link>
            {week.length > 0 && (
              <Link className="glance-row" href="/records?tab=medication">
                <span className="glance-k">Last {week.length} doses</span>
                <DoseStrip doses={week} legend={false} />
              </Link>
            )}
          </section>

          <section className="care-block" aria-label="Your care">
            <Link className="care-row" href="/care/access">
              <span className="care-t">
                <span className="care-k">Who can see this</span>
                <span className="care-v">
                  {team
                    ? `${team.display_name} · ${(teamDays ?? 0) <= 0 ? "access ended" : `${teamDays} day${teamDays === 1 ? "" : "s"} left`}`
                    : "Only you"}
                </span>
              </span>
              {unread > 0 && <span className="care-badge">{unread} new</span>}
              <span className="care-arrow" aria-hidden="true">
                →
              </span>
            </Link>
            <Link className="care-row" href="/prepare">
              <span className="care-t">
                <span className="care-k">{nextVisit ? "Next visit" : "Prepare for a visit"}</span>
                <span className="care-v">
                  {nextVisit
                    ? `${fmtDate(nextVisit.scheduled_for, tz)} · ${nextVisit.clinician ?? "your clinician"}`
                    : "One page your clinician can read in a minute"}
                </span>
              </span>
              <span className="care-arrow" aria-hidden="true">
                →
              </span>
            </Link>
          </section>
          </div>
        </section>
      </div>
    </main>
  );
}
