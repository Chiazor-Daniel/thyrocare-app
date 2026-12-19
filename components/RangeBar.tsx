/** Where a result sits against its reference range: a track, the normal zone, and a dot. */
export function rangeState(value: number, low: number | null, high: number | null): "low" | "ok" | "high" | null {
  if (low === null && high === null) return null;
  if (low !== null && value < low) return "low";
  if (high !== null && value > high) return "high";
  return "ok";
}

const WORD = { low: "Below range", ok: "In range", high: "Above range" } as const;

export default function RangeBar({ value, low, high }: { value: number; low: number | null; high: number | null }) {
  const state = rangeState(value, low, high);
  if (state === null || low === null || high === null || high <= low) return null;
  const pad = (high - low) * 0.6;
  const min = low - pad;
  const max = high + pad;
  const pct = (v: number) => Math.max(2, Math.min(98, ((v - min) / (max - min)) * 100));
  return (
    <span className={`range range--${state}`} role="img" aria-label={`${WORD[state]}: ${value} against ${low} to ${high}`}>
      <span className="range-track">
        <i className="range-zone" style={{ left: `${pct(low)}%`, width: `${pct(high) - pct(low)}%` }} />
        <i className="range-dot" style={{ left: `${pct(value)}%` }} />
      </span>
      <b>{WORD[state]}</b>
    </span>
  );
}
