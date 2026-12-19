"use client";

import { area, curveMonotoneX, extent, line, scaleLinear } from "d3";
import { useMemo, useState } from "react";
import type { TrendPoint } from "@/lib/queries";

const W = 560;
const H = 220;
const P = 46;
const BOTTOM = 30;

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/**
 * One unit per chart. The table beside it is always rendered, so the chart is
 * never the only way to read the values; hovering is a shortcut, not a gate.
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
  const [active, setActive] = useState<number | null>(null);
  const gradientId = `trend-${code.replace(/[^a-zA-Z0-9]/g, "")}`;

  const chart = useMemo(() => {
    const values = points.map((p) => p.value);
    if (refLow !== null) values.push(refLow);
    if (refHigh !== null) values.push(refHigh);
    const [lo, hi] = extent(values) as [number, number];
    const span = hi - lo || Math.max(Math.abs(hi) * 0.2, 1);
    const pad = span * 0.18;
    const x = scaleLinear()
      .domain([0, Math.max(1, points.length - 1)])
      .range([P, W - P]);
    const y = scaleLinear()
      .domain([lo - pad, hi + pad])
      .range([H - BOTTOM, 14])
      .nice();
    const linePath = line<TrendPoint>()
      .x((_, i) => x(i))
      .y((p) => y(p.value))
      .curve(curveMonotoneX)(points);
    const areaPath = area<TrendPoint>()
      .x((_, i) => x(i))
      .y0(H - BOTTOM)
      .y1((p) => y(p.value))
      .curve(curveMonotoneX)(points);
    const ticks = y.ticks(4);
    const xEvery = Math.max(1, Math.ceil((points.length - 1) / 4));
    return { x, y, linePath, areaPath, ticks, xEvery };
  }, [points, refLow, refHigh]);

  const { x, y, linePath, areaPath, ticks, xEvery } = chart;
  const n = points.length;
  const band =
    refLow !== null && refHigh !== null
      ? { y1: y(refHigh), y2: y(refLow) }
      : null;

  const pick = (event: React.PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * W;
    const i = Math.round(((px - P) / (W - P * 2)) * (n - 1));
    setActive(Math.max(0, Math.min(n - 1, i)));
  };

  const point = active === null ? null : points[active];
  const tipW = 148;
  const tipX = active === null ? 0 : Math.max(4, Math.min(W - tipW - 4, x(active) - tipW / 2));

  return (
    <svg
      className="trend-chart"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`${code} trend in ${unit}, ${n} confirmed results. Values are listed in the table below.`}
      onPointerMove={pick}
      onPointerDown={pick}
      onPointerLeave={() => setActive(null)}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--apricot)" stopOpacity="0.24" />
          <stop offset="1" stopColor="var(--apricot)" stopOpacity="0" />
        </linearGradient>
      </defs>

      {band && (
        <g>
          <rect x={P} y={band.y1} width={W - P * 2} height={Math.max(1, band.y2 - band.y1)} fill="var(--taken)" opacity="0.1" />
          <line x1={P} x2={W - P} y1={band.y1} y2={band.y1} stroke="var(--taken)" strokeOpacity="0.4" strokeDasharray="3 4" />
          <line x1={P} x2={W - P} y1={band.y2} y2={band.y2} stroke="var(--taken)" strokeOpacity="0.4" strokeDasharray="3 4" />
          <text x={W - P} y={band.y1 - 6} fontSize="10" textAnchor="end" fill="currentColor" opacity="0.6">
            reference {refLow}–{refHigh} {unit}
          </text>
        </g>
      )}

      {ticks.map((t) => (
        <g key={t}>
          <line x1={P} x2={W - P} y1={y(t)} y2={y(t)} stroke="currentColor" strokeOpacity="0.08" />
          <text x={P - 8} y={y(t) + 3} fontSize="10" textAnchor="end" fill="currentColor" opacity="0.55">
            {t}
          </text>
        </g>
      ))}

      <line x1={P} x2={W - P} y1={H - BOTTOM} y2={H - BOTTOM} stroke="currentColor" strokeOpacity="0.2" />
      <path d={areaPath ?? ""} fill={`url(#${gradientId})`} />
      <path d={linePath ?? ""} fill="none" stroke="var(--apricot)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />

      {active !== null && (
        <line x1={x(active)} x2={x(active)} y1={14} y2={H - BOTTOM} stroke="var(--apricot)" strokeOpacity="0.45" strokeDasharray="2 3" />
      )}

      {points.map((p, i) => (
        <g key={p.date}>
          <circle cx={x(i)} cy={y(p.value)} r={active === i ? 5.5 : 3.5} fill="var(--apricot)" />
          {n <= 4 && active === null && (
            <text x={i === 0 ? x(i) + 6 : x(i)} y={y(p.value) - 10} fontSize="10" textAnchor={i === 0 ? "start" : "middle"} fill="currentColor">
              {p.valueText}
            </text>
          )}
          {(i % xEvery === 0 || i === n - 1) && (
            <text x={x(i)} y={H - 8} fontSize="10" fill="currentColor" opacity="0.7" textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}>
              {shortDate(p.date)}
            </text>
          )}
        </g>
      ))}

      {point && (
        <g pointerEvents="none" aria-hidden="true">
          <rect x={tipX} y={10} width={tipW} height={38} rx="4" fill="var(--surface, #fff)" stroke="var(--line, #ddd)" />
          <text x={tipX + 9} y={25} fontSize="10" fill="currentColor" opacity="0.7">
            {shortDate(point.date)}
          </text>
          <text x={tipX + 9} y={40} fontSize="12.5" fontWeight="600" fill="currentColor">
            {point.valueText} {unit}
          </text>
        </g>
      )}
    </svg>
  );
}
