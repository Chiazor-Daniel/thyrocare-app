import { fmtDate, type TrendPoint } from "@/lib/queries";

/**
 * One unit per chart (rule 3). The table is always rendered alongside, so the
 * chart is never the only way to read the values.
 */
export default function TrendChart({ code, unit, points }: { code: string; unit: string; points: TrendPoint[] }) {
  const W = 320;
  const H = 150;
  const P = 28;
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const x = (i: number) => P + (i * (W - P * 2)) / Math.max(1, points.length - 1);
  const y = (v: number) => H - P - 12 - ((v - min) / span) * (H - P * 2 - 24);
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const area = `${path} L${x(points.length - 1).toFixed(1)},${H - P} L${x(0).toFixed(1)},${H - P} Z`;
  const gradientId = `trend-${code.replace(/[^a-zA-Z0-9]/g, "")}`;
  const anchor = (i: number) => (i === 0 ? "start" : i === points.length - 1 ? "end" : "middle");

  return (
    <svg className="trend-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${code} trend in ${unit}, ${points.length} results`}>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--apricot)" stopOpacity="0.26" />
          <stop offset="1" stopColor="var(--apricot)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <line x1={P} y1={H - P} x2={W - P} y2={H - P} stroke="currentColor" strokeOpacity="0.2" />
      <path d={area} fill={`url(#${gradientId})`} stroke="none" />
      <path d={path} fill="none" stroke="var(--apricot)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      {points.map((p, i) => (
        <g key={p.date}>
          <circle cx={x(i)} cy={y(p.value)} r="3.5" fill="var(--apricot)" />
          <text x={x(i)} y={y(p.value) - 9} fontSize="10" fill="currentColor" textAnchor={anchor(i)}>
            {p.valueText}
          </text>
          <text x={x(i)} y={H - 6} fontSize="10" fill="currentColor" opacity="0.7" textAnchor={anchor(i)}>
            {fmtDate(p.date)}
          </text>
        </g>
      ))}
    </svg>
  );
}
