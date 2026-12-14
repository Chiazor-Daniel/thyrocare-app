const SIZE = 56;
const STROKE = 5;

/** Static SVG ring: taken / answered. A null rate means no explicit answers yet. */
export default function AdherenceRing({ rate }: { rate: number | null }) {
  const radius = (SIZE - STROKE) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = rate === null ? 0 : Math.round(rate * 100);

  return (
    <span
      className="adh-ring"
      role="img"
      aria-label={rate === null ? "No dose answers yet" : `${pct}% of answered doses taken`}
    >
      <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
        <circle className="ring-track" cx={SIZE / 2} cy={SIZE / 2} r={radius} strokeWidth={STROKE} />
        {rate !== null && (
          <circle
            className="ring-value"
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={radius}
            strokeWidth={STROKE}
            strokeDasharray={`${(circumference * pct) / 100} ${circumference}`}
            transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
          />
        )}
      </svg>
      <span className="ring-label">{rate === null ? "—" : `${pct}%`}</span>
    </span>
  );
}
