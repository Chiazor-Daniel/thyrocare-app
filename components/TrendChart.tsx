"use client";

import { area, curveMonotoneX, extent, line, scaleLinear, scaleLog, scaleUtc } from "d3";
import { useState } from "react";
import { useWidth } from "@/components/useWidth";
import { rangeWord, wantsLog } from "@/lib/timeline-view";
import { fmtDate, fmtFullDate } from "@/lib/when";
import type { TrendPoint } from "@/lib/queries";

const H = 230;
const TOP = 26;
const BOTTOM = 30;
const LEFT = 34;
const RIGHT = 20;

/**
 * One test in one unit on a true time axis, so two close samples look close. The values are also in the
 * table beside it: the chart is never the only way to read them.
 */
export default function TrendChart({
  code,
  unit,
  points,
  refLow,
  refHigh,
}: {
  code: string;
  unit: string;
  points: TrendPoint[];
  refLow: number | null;
  refHigh: number | null;
}) {
  const [box, W] = useWidth<HTMLDivElement>(720);
  const [picked, setPicked] = useState<number | null>(null);
  const n = points.length;
  const active = Math.min(picked ?? n - 1, n - 1);
  const at = points.map((p) => Date.parse(`${p.date.slice(0, 10)}T12:00:00Z`));

  const [lo, hi] = extent([...points.map((p) => p.value), refLow ?? points[0]!.value, refHigh ?? points[0]!.value]) as [number, number];
  const pad = (hi - lo || 1) * 0.12;
  const x = scaleUtc().domain([at[0]!, at[n - 1]!]).range([LEFT + 14, W - RIGHT]);
  const log = wantsLog(code, points.map((p) => p.value), refLow);
  const y = log
    ? // Whole pixels: Math.log differs in its last digit between Node and browsers, which breaks hydration.
      scaleLog().domain([lo * 0.7, hi * 1.3]).rangeRound([H - BOTTOM, TOP])
    : scaleLinear().domain([Math.max(0, lo - pad), hi + pad]).range([H - BOTTOM, TOP]);
  const idx = points.map((_, i) => i);
  const linePath = line<number>().x((i) => x(at[i]!)).y((i) => y(points[i]!.value)).curve(curveMonotoneX)(idx);
  const areaPath = area<number>().x((i) => x(at[i]!)).y0(H - BOTTOM).y1((i) => y(points[i]!.value)).curve(curveMonotoneX)(idx);
  const band = refLow !== null && refHigh !== null;

  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    setPicked(at.reduce((best, t, i) => (Math.abs(x(t) - px) < Math.abs(x(at[best]!) - px) ? i : best), 0));
  };

  const p = points[active]!;
  const word = rangeWord(p.value, refLow, refHigh);
  const prev = points[active - 1];
  // Keep date labels apart: skip one that would touch the last label drawn.
  const labelled = idx.reduce<number[]>((kept, i) => {
    const px = x(at[i]!);
    const clear = i === n - 1 || (x(at[n - 1]!) - px >= 58 && (!kept.length || px - x(at[kept.at(-1)!]!) >= 58));
    return clear ? [...kept, i] : kept;
  }, []);
  const gradient = `trend-${code.replace(/[^a-zA-Z0-9]/g, "")}`;

  return (
    <div ref={box}>
      <div className="stat-head">
        <p>
          <b>{p.valueText}</b> {unit}
          {word && <em className={word === "in range" ? "ok" : "out"}>{word}</em>}
          <span>
            {fmtFullDate(p.date)}
            {prev ? ` · was ${prev.valueText} on ${fmtDate(prev.date)}` : ""}
          </span>
        </p>
      </div>
      <svg
        className="chart"
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${code} in ${unit}, ${n} confirmed results from ${fmtDate(points[0]!.date)} to ${fmtDate(points[n - 1]!.date)}. Values are listed below.`}
        onPointerMove={pick}
        onPointerDown={pick}
        onPointerLeave={() => setPicked(null)}
      >
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--apricot)" stopOpacity="0.20" />
            <stop offset="1" stopColor="var(--apricot)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {band && (
          <>
            <rect x={LEFT} width={W - LEFT - RIGHT + 10} y={y(refHigh)} height={Math.max(2, y(refLow) - y(refHigh))} className="tl-band" />
            <text x={LEFT - 6} y={y(refHigh) + 4} textAnchor="end" className="chart-ref">{refHigh}</text>
            <text x={LEFT - 6} y={y(refLow) + 4} textAnchor="end" className="chart-ref">{refLow}</text>
            <text x={LEFT + 8} y={y(refHigh) + 17} className="chart-ref">Lab range{log ? " (log scale)" : ""}</text>
          </>
        )}
        <path d={areaPath ?? ""} fill={`url(#${gradient})`} />
        <path d={linePath ?? ""} className="chart-line" />
        <line x1={x(at[active]!)} x2={x(at[active]!)} y1={TOP - 8} y2={H - BOTTOM} className="chart-cursor" />
        {points.map((q, i) => (
          <g key={q.date}>
            <circle cx={x(at[i]!)} cy={y(q.value)} r={i === active ? 7 : 5} className={rangeWord(q.value, refLow, refHigh) === "in range" ? "tl-pt tl-pt--ok" : "tl-pt"} />
            {(i === active || labelled.includes(i)) && (
              <text x={x(at[i]!)} y={y(q.value) - 13} textAnchor={i === n - 1 ? "end" : "middle"} className={i === active ? "chart-val chart-val--on" : "chart-val"}>
                {q.valueText}
              </text>
            )}
          </g>
        ))}
        {labelled.map((i) => (
          <text key={i} x={x(at[i]!)} y={H - 9} textAnchor={i === n - 1 ? "end" : "middle"}>{fmtDate(points[i]!.date)}</text>
        ))}
      </svg>
    </div>
  );
}
