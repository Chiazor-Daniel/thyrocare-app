import { doseInstantOn } from "@/lib/schedule";
import { displayStatus } from "@/lib/rules";
import { localDateIn } from "@/lib/queries";
import { fmtClock, fmtDate, when } from "@/lib/when";

const WORD: Record<string, string> = {
  taken: "taken",
  delayed: "taken late",
  skipped: "skipped",
  missed: "missed",
  unanswered: "no answer",
  scheduled: "upcoming",
};
const RANK = ["missed", "skipped", "unanswered", "delayed", "scheduled", "taken"];

/** Five weeks of doses as a calendar, Monday first: weekday patterns show without reading a table. */
export default function DoseCalendar({ doses, tz }: { doses: { response_status: string; scheduled_at: string }[]; tz: string }) {
  const byDay = new Map<string, { status: string; at: string }[]>();
  for (const d of doses) {
    const key = localDateIn(new Date(d.scheduled_at), tz);
    byDay.set(key, [...(byDay.get(key) ?? []), { status: displayStatus(d.response_status, d.scheduled_at), at: d.scheduled_at }]);
  }
  const today = localDateIn(new Date(), tz);
  const noon = doseInstantOn(today, "12:00", tz)!.getTime();
  const weekday = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const cells = Array.from({ length: 35 }, (_, i) => localDateIn(new Date(noon + (i - 28 - weekday) * 864e5), tz));

  return (
    <div className="cal">
      <div className="cal-grid" role="list" aria-label="Doses in the last five weeks">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <span key={d} className="cal-head" aria-hidden="true">{d}</span>
        ))}
        {cells.map((key) => {
          const day = byDay.get(key) ?? [];
          // Two doses in a day: the cell shows the one that needs a look.
          const worst = day.map((d) => d.status).sort((a, b) => RANK.indexOf(a) - RANK.indexOf(b))[0];
          const text = day.map((d) => `${fmtClock(d.at, tz)} ${WORD[d.status]}`).join(", ") || "no dose";
          return (
            <span
              key={key}
              role="listitem"
              className={`cal-day cal-day--${worst ?? "none"}${key === today ? " cal-day--today" : ""}${key > today ? " cal-day--future" : ""}`}
              title={`${fmtDate(key)}: ${text}`}
              aria-label={`${when(key, tz, { weekday: "long", day: "numeric", month: "long" })}: ${text}`}
            >
              {Number(key.slice(8))}
            </span>
          );
        })}
      </div>
      <p className="cal-key" aria-hidden="true">
        <span><i className="cal-day--taken" />Taken</span>
        <span><i className="cal-day--delayed" />Late</span>
        <span><i className="cal-day--missed" />Skipped or missed</span>
        <span><i className="cal-day--unanswered" />No answer</span>
      </p>
    </div>
  );
}
