"use client";

import { curveMonotoneX, extent, line, scaleLinear, scaleUtc } from "d3";
import { useWidth } from "@/components/useWidth";
import { fmtDate } from "@/lib/when";
import type { SensorReading } from "@/lib/sensor";

const H = 170;

/** Heart rate over time. New readings arrive over the live stream; the list below carries the same values. */
export default function SensorSpark({ readings, tz }: { readings: SensorReading[]; tz: string }) {
  const [box, W] = useWidth<HTMLDivElement>(720);
  const at = readings.map((r) => Date.parse(r.recorded_at));
  const [lo, hi] = extent(readings.map((r) => r.value)) as [number, number];
  const first = readings[0]!;
  const last = readings[readings.length - 1]!;
  const x = scaleUtc().domain([at[0]!, Math.max(at[at.length - 1]!, at[0]! + 1)]).range([38, W - 12]);
  const y = scaleLinear().domain([lo - 6, hi + 6]).range([H - 28, 12]);
  const path = line<SensorReading>().x((r) => x(Date.parse(r.recorded_at))).y((r) => y(r.value)).curve(curveMonotoneX)(readings);
  const ticks = [...new Set([lo, Math.round((lo + hi) / 2), hi])];

  return (
    <div ref={box}>
      <svg
        className="chart"
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Resting heart rate, ${readings.length} readings between ${lo} and ${hi} bpm, latest ${last.value}.`}
      >
        {ticks.map((v) => (
          <g key={v}>
            <line x1={38} x2={W - 12} y1={y(v)} y2={y(v)} className="tl-row" />
            <text x={30} y={y(v) + 4} textAnchor="end">{v}</text>
          </g>
        ))}
        <path d={path ?? ""} className="chart-line" />
        {readings.map((r, i) => (
          <circle key={r.id} cx={x(at[i]!)} cy={y(r.value)} r={i === readings.length - 1 ? 6 : 3} fill="var(--apricot)">
            <title>{`${fmtDate(r.recorded_at, tz)}: ${r.value} bpm`}</title>
          </circle>
        ))}
        <text x={38} y={H - 7}>{fmtDate(first.recorded_at, tz)}</text>
        {readings.length > 1 && <text x={W - 12} y={H - 7} textAnchor="end">{fmtDate(last.recorded_at, tz)}</text>}
      </svg>
    </div>
  );
}
