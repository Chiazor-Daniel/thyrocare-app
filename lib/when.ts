/**
 * Dates as the patient's own clock shows them. The server runs in UTC, so every instant must be
 * formatted with an explicit zone; a bare calendar date ("2026-11-28") has no zone and never shifts.
 */
export const DEFAULT_TZ = "Europe/Berlin";

const isDay = (iso: string) => /^\d{4}-\d{2}-\d{2}$/.test(iso);

export function when(iso: string, tz: string, opts: Intl.DateTimeFormatOptions) {
  return new Date(iso).toLocaleString("en-GB", { ...opts, timeZone: isDay(iso) ? "UTC" : tz });
}

/** 28 Nov */
export const fmtDate = (iso: string, tz = DEFAULT_TZ) => when(iso, tz, { day: "numeric", month: "short" });
/** 28 Nov 2026 */
export const fmtFullDate = (iso: string, tz = DEFAULT_TZ) => when(iso, tz, { day: "numeric", month: "short", year: "numeric" });
/** 07:00 */
export const fmtClock = (iso: string, tz = DEFAULT_TZ) => when(iso, tz, { hour: "2-digit", minute: "2-digit" });
/** 28 Nov, 07:00 */
export const fmtStamp = (iso: string, tz = DEFAULT_TZ) => when(iso, tz, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
