import { fmtDate } from "@/lib/when";

const LABEL: Record<string, string> = {
  taken: "Taken",
  delayed: "Delayed",
  skipped: "Skipped",
  missed: "Missed",
  unanswered: "No answer",
};

/** The last doses as one row of dots, oldest first, so a pattern shows at a glance. */
export default function DoseStrip({ doses, legend = true }: { doses: { response_status: string; scheduled_at: string }[]; legend?: boolean }) {
  if (doses.length === 0) return null;
  const ordered = [...doses].reverse();
  const taken = doses.filter((d) => d.response_status === "taken").length;
  return (
    <div className="dose-strip" role="img" aria-label={`Last ${doses.length} doses: ${taken} taken`}>
      <div className="dose-dots">
        {ordered.map((d, i) => (
          <i
            key={i}
            className={`dose-dot dose-dot--${d.response_status}`}
            title={`${fmtDate(d.scheduled_at)}: ${LABEL[d.response_status] ?? d.response_status}`}
          />
        ))}
      </div>
      {legend && <p className="dose-key">
        <span><i className="dose-dot dose-dot--taken" />Taken</span>
        <span><i className="dose-dot dose-dot--delayed" />Late</span>
        <span><i className="dose-dot dose-dot--missed" />Skipped or missed</span>
        <span><i className="dose-dot dose-dot--unanswered" />No answer</span>
      </p>}
    </div>
  );
}
