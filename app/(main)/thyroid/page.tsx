import Link from "next/link";
import ThyroidBust from "@/components/ThyroidBust";
import Toast from "@/components/Toast";
import StartCheckIn from "@/components/StartCheckIn";
import { voiceAvailable } from "@/lib/deepgram";
import NextDose from "@/components/NextDose";
import ReminderBell from "@/components/ReminderBell";
import { snoozeView } from "@/lib/schedule";
import { logDose, snoozeDose } from "@/app/actions";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import { ensureDoseToday, fmtDate, fmtTime, getDoseToday, getMedication, latestResult, pendingResult, localDateIn, patientTimezone } from "@/lib/queries";
import { displayStatus } from "@/lib/rules";
import { daysUntil, nextAppointmentForPatient, unreadMessages } from "@/lib/care";
import { nextDoseAt } from "@/lib/schedule";
import StatusPill from "@/components/StatusPill";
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
  const time = med ? fmtTime(JSON.parse(med.times_json)[0]) : "";
  const profile = db.prepare("SELECT condition FROM patient_profiles WHERE user_id = ?").get(u.id) as { condition?: string };
  const condition = profile?.condition === "hyper" ? "hyper" : "hypo";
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
        <ThyroidBust waiting={status === "unanswered"} bloom={sp.toast === "Check-in saved to your journal"} />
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

          <h1>Your thyroid</h1>

          {firstRun.some((s) => !s.done) && (
            <Link className="start-chip" href="/start">
              Getting started · {firstRun.filter((s) => s.done).length} of {firstRun.length} <span aria-hidden="true">→</span>
            </Link>
          )}

          <p className="caption">
            <span className="when-rest">Tap the illustration to focus</span>
            <span className="when-focus">Tap to return</span>
          </p>

          <div className="today-card">
          <div className="rows">
            <div className="today-label">Today</div>
            <div className="row row--dose">
              <Link className="row-main" href="/medications">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
                  <path d="M7.05 16.95a4 4 0 0 1 0-5.66l4.24-4.24a4 4 0 0 1 5.66 5.66l-4.24 4.24a4 4 0 0 1-5.66 0Z" />
                  <path d="M9.2 9.2l5.6 5.6" />
                </svg>
                <div className="t">
                  <div className="l">{med ? med.name : "Add your medication"}</div>
                  <div className="s">
                    {med ? <StatusPill status={pillStatus} /> : <span className="muted">Tap to set up your dose</span>}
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
              </Link>
              <div className="v">{time || "—"}</div>
              {med && dose && dose.response_status === "unanswered" && (
                <ReminderBell eventId={dose.id} action={snoozeDose} {...snoozeView(dose.snoozed_until, tz)} />
              )}

              {med && dose && (
                <DoseResponse
                  eventId={dose.id}
                  current={dose.response_status}
                  recordedAt={dose.responded_at ? new Date(dose.responded_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : null}
                  action={logDose}
                />
              )}
            </div>

            <Link className="row row--labs" href={labsHref}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9.5 3.5h5M10.5 3.5V9L5.8 17a2 2 0 0 0 1.7 3h9a2 2 0 0 0 1.7-3L13.5 9V3.5" />
              </svg>
              <div className="t">
                <div className="l">{pendingIsLatest ? "TSH report" : "Latest TSH"}</div>
                <div className="s">
                  {pendingIsLatest
                    ? "Needs review — not confirmed"
                    : tsh
                    ? `Sample: ${fmtDate(tsh.sample_date)} · confirmed`
                    : pendingTsh
                      ? "Needs review — not confirmed"
                      : "No lab report yet · add one"}
                </div>
              </div>
              <div className="v">{pendingIsLatest ? "Review →" : tsh ? `${tsh.value_text} ${tsh.unit}` : pendingTsh ? "Review →" : "—"}</div>
            </Link>
          </div>

          <StartCheckIn condition={condition} medication={med?.name ?? null} voice={voiceAvailable()} />

          <div className="thy-links">
            <Link href="/care/messages">
              Messages{unread > 0 ? ` · ${unread} new` : ""}
            </Link>
            <Link href="/prepare">Prepare visit</Link>
          </div>

          {pendingTsh && (
            <Link className={pendingIsLatest ? "attention attention--in-row" : "attention"} href={`/records/labs/${pendingTsh.report_id}`}>
              <span>
                <span className="attention-label">Lab report needs review</span>
                <span className="attention-body">Check the sample from {fmtDate(pendingTsh.sample_date)}</span>
              </span>
            </Link>
          )}

          <section className="care-block" aria-label="Your care">
            <div className="care-head">Your care</div>
            <Link className="care-row" href="/care/access">
              <span className="care-t">
                <span className="care-k">Care team &amp; access</span>
                <span className="care-v">
                  {team
                    ? `${team.display_name} · ${(teamDays ?? 0) <= 0 ? "access ended" : `${teamDays} day${teamDays === 1 ? "" : "s"} left`}`
                    : "No one has access"}
                </span>
              </span>
              {unread > 0 && <span className="care-badge">{unread} new</span>}
              <span className="care-arrow" aria-hidden="true">
                →
              </span>
            </Link>
            <Link className="care-row" href="/prepare">
              <span className="care-t">
                <span className="care-k">Prepare visit</span>
                <span className="care-v">
                  {nextVisit
                    ? `${fmtDate(nextVisit.scheduled_for.slice(0, 10))} · ${nextVisit.clinician ?? "your clinician"}`
                    : "One-page summary for the appointment"}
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
