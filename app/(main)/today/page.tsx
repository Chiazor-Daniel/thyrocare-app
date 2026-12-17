import Image from "next/image";
import Link from "next/link";
import BrandMark from "@/components/BrandMark";
import DoseResponse from "@/components/DoseResponse";
import StartCheckIn from "@/components/StartCheckIn";
import StatusPill from "@/components/StatusPill";
import Toast from "@/components/Toast";
import { logDose } from "@/app/actions";
import { db } from "@/lib/db";
import { requirePatient } from "@/lib/session";
import { ensureDoseToday, fmtDate, getDoseToday, getMedication, latestResult, pendingResult, patientTimezone } from "@/lib/queries";
import { displayStatus } from "@/lib/rules";
import { daysUntil, nextAppointmentForPatient, unreadMessages } from "@/lib/care";
import { firstRunSteps } from "@/lib/firstRun";

export default async function Today({ searchParams }: { searchParams: Promise<{ toast?: string }> }) {
  const u = await requirePatient();
  const { toast } = await searchParams;
  ensureDoseToday(u.id);

  const med = getMedication(u.id);
  const dose = getDoseToday(u.id);
  const tsh = latestResult(u.id, "TSH");
  const pendingTsh = pendingResult(u.id, "TSH");
  const unread = unreadMessages(u.id);
  const nextVisit = nextAppointmentForPatient(u.id);
  const firstRun = firstRunSteps(u.id);
  const nextStep = firstRun.find((step) => !step.done);
  const profile = db.prepare("SELECT condition FROM patient_profiles WHERE user_id = ?").get(u.id) as { condition?: string } | undefined;
  const condition = profile?.condition === "hyper" ? "hyper" : "hypo";
  const tz = patientTimezone(u.id);
  const now = new Date();
  const dateLabel = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).format(now);
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(now));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const firstName = u.display_name.split(" ")[0];
  const initials = u.display_name.split(" ").map((part) => part[0]).slice(0, 2).join("").toUpperCase();
  const doseTimes: string[] = med ? (JSON.parse(med.times_json) as string[]) : [];
  const doseTime = doseTimes[0] ? formatTime(doseTimes[0]) : null;
  const doseStatus = dose ? displayStatus(dose.response_status ?? "unanswered", dose.scheduled_at) : "unanswered";
  const lastCheckin = db.prepare("SELECT captured_at FROM symptom_entries WHERE patient_id = ? ORDER BY captured_at DESC LIMIT 1").get(u.id) as { captured_at: string } | undefined;
  const grant = db.prepare(
    `SELECT g.expires_at, c.display_name FROM share_grants g JOIN users c ON c.id = g.clinician_id
     WHERE g.patient_id = ? AND g.revoked_at IS NULL AND g.expires_at > ? ORDER BY g.id DESC LIMIT 1`
  ).get(u.id, now.toISOString()) as { expires_at: string; display_name: string } | undefined;
  const hasAttention = Boolean(pendingTsh || unread > 0 || nextStep);

  return (
    <main className="page today-nord">
      <div className="tn-shell">
        <header className="tn-topbar">
          <BrandMark />
          <Link className="tn-avatar" href="/settings" aria-label="Account settings">{initials}</Link>
        </header>

        <header className="tn-head">
          <div>
            <p className="tn-date">{dateLabel}</p>
            <h1>{greeting}, {firstName}</h1>
            <p className="tn-lede">A check-in and a dose answer keep your record current.</p>
          </div>
        </header>

        <Toast msg={toast} />

        <div className="tn-grid">
          <div className="tn-col">
            <section className="tn-card tn-checkin" aria-labelledby="tn-checkin-heading">
              <span className="tn-eyebrow">Daily check-in</span>
              <h2 id="tn-checkin-heading">How are you feeling today?</h2>
              <p className="tn-copy">Record what changed in about a minute. Choose “None of these” if nothing has.</p>
              <div className="tn-checkin-actions">
                <StartCheckIn condition={condition} medication={med?.name ?? null} />
                {lastCheckin && (
                  <span className="tn-last-checkin">
                    Last check-in {fmtDate(lastCheckin.captured_at.slice(0, 10))} · <Link href="/journal">Open journal</Link>
                  </span>
                )}
              </div>
            </section>

            <section className="tn-card tn-dose-card" aria-labelledby="tn-med-heading">
              <div className="tn-card-head">
                <h2 id="tn-med-heading">Medication</h2>
                {doseTime && <span className="tn-time">{doseTime}</span>}
              </div>
              {med && dose ? (
                <>
                  <div className="tn-med-row">
                    <div className="tn-med-copy">
                      <h3 className="tn-med-name">{med.name}</h3>
                      <p className="tn-med-meta">{med.dose_value} {med.dose_unit}{med.instructions ? ` · ${med.instructions}` : ""}</p>
                    </div>
                    <StatusPill status={doseStatus} />
                  </div>
                  <div className="tn-dose-control">
                    <DoseResponse
                      eventId={dose.id}
                      current={dose.response_status}
                      recordedAt={dose.responded_at ? new Date(dose.responded_at).toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" }) : null}
                      action={logDose}
                    />
                  </div>
                  <Link className="tn-text-link tn-med-schedule" href="/medications">View schedule <span aria-hidden="true">→</span></Link>
                </>
              ) : (
                <div className="tn-med-empty">
                  <h3>No medication added</h3>
                  <p>Add what you take and when. The dose answer will then appear here each day.</p>
                  <Link className="tn-btn tn-btn-quiet" href="/medications">Add medication <span aria-hidden="true">→</span></Link>
                </div>
              )}
            </section>

            {hasAttention && (
              <section className="tn-card" aria-labelledby="tn-record-heading">
                <div className="tn-card-head">
                  <h2 id="tn-record-heading">On your record</h2>
                </div>
                <ul className="tn-list">
                  {pendingTsh && (
                    <li>
                      <Link href="/records?tab=labs">
                        <span className="tn-list-icon" aria-hidden="true"><Icon name="flask" /></span>
                        <span><strong>Review lab values</strong><small>From the sample on {fmtDate(pendingTsh.sample_date)}</small></span>
                        <span className="tn-arrow" aria-hidden="true">→</span>
                      </Link>
                    </li>
                  )}
                  {unread > 0 && (
                    <li>
                      <Link href="/prepare/share#messages">
                        <span className="tn-list-icon" aria-hidden="true"><Icon name="message" /></span>
                        <span><strong>{unread === 1 ? "1 new message" : `${unread} new messages`}</strong><small>From your care team</small></span>
                        <span className="tn-arrow" aria-hidden="true">→</span>
                      </Link>
                    </li>
                  )}
                  {nextStep && (
                    <li>
                      <Link href={nextStep.href}>
                        <span className="tn-list-icon" aria-hidden="true"><Icon name="check" /></span>
                        <span><strong>Getting started</strong><small>{nextStep.title}</small></span>
                        <span className="tn-arrow" aria-hidden="true">→</span>
                      </Link>
                    </li>
                  )}
                </ul>
              </section>
            )}
          </div>

          <aside className="tn-col tn-side">
            <Link className="tn-thyroid" href="/thyroid" aria-label="Explore your thyroid anatomy">
              <Image src="/thyroid/rest.webp" alt="Luminous blue illustration of the neck with the thyroid gland highlighted in apricot" width={960} height={540} sizes="(min-width: 900px) 360px, 100vw" priority />
              <span className="tn-thyroid-copy">
                <span className="tn-eyebrow tn-eyebrow-light">Your thyroid</span>
                <span className="tn-thyroid-link">Explore the anatomy <span aria-hidden="true">→</span></span>
              </span>
            </Link>

            <section className="tn-card tn-lab-card" aria-labelledby="tn-lab-heading">
              <div className="tn-card-head">
                <h2 id="tn-lab-heading">Latest lab</h2>
                <Link className="tn-text-link" href="/records?tab=labs">All results</Link>
              </div>
              {tsh ? (
                <>
                  <div className="tn-lab-value">
                    <span className="tn-lab-number">{tsh.value_text}</span>
                    <span className="tn-lab-unit">{tsh.unit}</span>
                  </div>
                  <p className="tn-lab-meta">TSH · reference {tsh.ref_text}</p>
                  <p className="tn-lab-meta">Sample {fmtDate(tsh.sample_date)} · patient-confirmed</p>
                </>
              ) : (
                <div className="tn-empty">
                  <p>No confirmed lab values yet.</p>
                  <Link className="tn-btn tn-btn-quiet" href="/records?tab=labs">View reports <span aria-hidden="true">→</span></Link>
                </div>
              )}
            </section>

            <section className="tn-card tn-care-card" aria-labelledby="tn-care-heading">
              <div className="tn-card-head">
                <h2 id="tn-care-heading">Care</h2>
              </div>
              <ul className="tn-care-list">
                <li>
                  <Link href="/prepare/share">
                    <span><strong>Care team</strong><small>{grant ? `${grant.display_name} · ${daysUntil(grant.expires_at)} day${daysUntil(grant.expires_at) === 1 ? "" : "s"} left` : "No one has access"}</small></span>
                    <span className="tn-arrow" aria-hidden="true">→</span>
                  </Link>
                </li>
                <li>
                  <Link href="/prepare">
                    <span><strong>Prepare visit</strong><small>{nextVisit ? `${fmtDate(nextVisit.scheduled_for.slice(0, 10))} · ${nextVisit.clinician ?? "your clinician"}` : "One-page summary for your appointment"}</small></span>
                    <span className="tn-arrow" aria-hidden="true">→</span>
                  </Link>
                </li>
              </ul>
            </section>
          </aside>
        </div>
      </div>
    </main>
  );
}

function formatTime(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  const ampm = h >= 12 ? "PM" : "AM";
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${ampm}`;
}

function Icon({ name }: { name: "flask" | "message" | "check" }) {
  if (name === "flask") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9.5 3.5h5M10.5 3.5V9L5.8 17a2 2 0 0 0 1.7 3h9a2 2 0 0 0 1.7-3L13.5 9V3.5" />
      </svg>
    );
  }
  if (name === "message") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4.5 6.5h15v10h-8l-4.5 3v-3H4.5z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12.5l4.2 4.2L19 7" />
    </svg>
  );
}
