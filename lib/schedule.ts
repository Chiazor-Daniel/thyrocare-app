/**
 * Dose timing in the patient's own timezone. Pure functions only: the thyroid
 * screen computes the next dose on every render and a client component ticks
 * the countdown, so nothing here may touch the database.
 */

/** Quiet hours are 21:00–07:00 local: the screen stops asking for answers. */
export const QUIET_START_MINUTES = 21 * 60;
export const QUIET_END_MINUTES = 7 * 60;

export function hhmmToMinutes(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const hours = Number(m[1]);
  const minutes = Number(m[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export function minutesToHHMM(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

export function isQuietMinutes(minutes: number): boolean {
  return minutes >= QUIET_START_MINUTES || minutes < QUIET_END_MINUTES;
}

type WallClock = { year: number; month: number; day: number; hour: number; minute: number; second: number };

function wallClock(date: Date, tz: string): WallClock {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    hour: Number(p.hour) % 24,
    minute: Number(p.minute),
    second: Number(p.second),
  };
}

function offsetMs(date: Date, tz: string): number {
  const w = wallClock(date, tz);
  return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second) - date.getTime();
}

/** Wall clock in `tz` to an instant. One offset probe: fine for the offered zones. */
function instantAt(year: number, month: number, day: number, minutes: number, tz: string): Date {
  const guess = Date.UTC(year, month - 1, day, Math.floor(minutes / 60), minutes % 60);
  return new Date(guess - offsetMs(new Date(guess), tz));
}

/** Instant of `hhmm` on a local calendar date (`YYYY-MM-DD`) in `tz`. */
export function doseInstantOn(localDate: string, hhmm: string, tz: string): Date | null {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate);
  const minutes = hhmmToMinutes(hhmm);
  if (!date || minutes === null) return null;
  return instantAt(Number(date[1]), Number(date[2]), Number(date[3]), minutes, tz);
}

export type NextDose = { at: Date; hhmm: string; quiet: boolean; minutesUntil: number };

/** Earliest scheduled time strictly after `now`, today or tomorrow. */
export function nextDoseAt(times: string[], tz = "Europe/Berlin", now = new Date()): NextDose | null {
  const scheduled = times
    .map(hhmmToMinutes)
    .filter((m): m is number => m !== null)
    .sort((a, b) => a - b);
  if (scheduled.length === 0) return null;

  const local = wallClock(now, tz);
  for (let add = 0; add <= 1; add++) {
    const day = new Date(Date.UTC(local.year, local.month - 1, local.day + add));
    const candidates = scheduled
      .map((minutes) => ({
        minutes,
        at: instantAt(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), minutes, tz),
      }))
      .filter((c) => c.at.getTime() > now.getTime());
    if (candidates.length > 0) {
      const { minutes, at } = candidates[0];
      return {
        at,
        hhmm: minutesToHHMM(minutes),
        quiet: isQuietMinutes(minutes),
        minutesUntil: Math.max(0, Math.round((at.getTime() - now.getTime()) / 60_000)),
      };
    }
  }
  return null;
}

/** "in 3 h 20 m" — shared by the server render and the ticking client. */
export function formatCountdown(minutesUntil: number): string {
  if (minutesUntil <= 0) return "due now";
  const hours = Math.floor(minutesUntil / 60);
  const minutes = minutesUntil % 60;
  if (hours === 0) return `in ${minutes} m`;
  if (minutes === 0) return `in ${hours} h`;
  return `in ${hours} h ${minutes} m`;
}

/** How today's reminder looks: nothing set, snoozed for a short while, or dismissed for the day. */
export function snoozeView(snoozedUntil: string | null, tz: string, now = Date.now()) {
  const t = snoozedUntil ? new Date(snoozedUntil).getTime() : 0;
  if (t <= now) return { state: "none" as const, until: null };
  if (t - now > 6 * 3_600_000) return { state: "dismissed" as const, until: null };
  return {
    state: "snoozed" as const,
    until: new Date(t).toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" }),
  };
}

/** When today's reminder should ring: the snoozed time if there is one, else the dose time. Null when off, past or answered. */
export function alarmAt(
  dose: { scheduled_at: string; response_status: string | null; snoozed_until: string | null } | undefined,
  tz: string,
  now = Date.now()
): string | null {
  if (!dose || dose.response_status !== "unanswered") return null;
  const { state } = snoozeView(dose.snoozed_until, tz, now);
  if (state === "dismissed") return null;
  const at = state === "snoozed" ? dose.snoozed_until! : dose.scheduled_at;
  return new Date(at).getTime() > now ? at : null;
}
