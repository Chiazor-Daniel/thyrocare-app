import { wantsLog } from "@/lib/timeline-view";

/** A few points and the lab range, small enough for a list row. The numbers beside it carry the meaning. */
export default function MiniTrend({ code, values, refLow, refHigh }: { code: string; values: number[]; refLow: number | null; refHigh: number | null }) {
  if (values.length < 2) return null;
  const scale = wantsLog(code, values, refLow) ? Math.log : (v: number) => v;
  const points = values.map(scale);
  const low = refLow === null ? null : scale(refLow);
  const high = refHigh === null ? null : scale(refHigh);
  const W = 84;
  const H = 30;
  const all = [...points, low ?? points[0]!, high ?? points[0]!];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const y = (v: number) => H - 4 - ((v - min) / (max - min || 1)) * (H - 8);
  const x = (i: number) => 4 + (i / (points.length - 1)) * (W - 8);
  const last = points.length - 1;
  const ok = low !== null && high !== null && points[last]! >= low && points[last]! <= high;
  return (
    <svg className="mini" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {low !== null && high !== null && <rect x={0} width={W} y={y(high)} height={Math.max(2, y(low) - y(high))} rx={2} className="tl-band" />}
      <polyline points={points.map((v, i) => `${x(i)},${y(v)}`).join(" ")} className="mini-line" />
      <circle cx={x(last)} cy={y(points[last]!)} r={3.5} className={ok ? "tl-pt--ok" : "tl-pt"} strokeWidth={0} />
    </svg>
  );
}
