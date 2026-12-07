"use client";

import { curveMonotoneX, extent, line, scaleLinear } from "d3";
import { useMemo } from "react";
import type { SensorReading } from "@/lib/sensor";

const W = 560;
const H = 150;
const P = 36;

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** Live heart-rate sparkline. The readings table beside it carries the same values. */
export default function SensorSpark({ readings }: { readings: SensorReading[] }) {
  const chart = useMemo(() => {
    const values = readings.map((r) => r.value);
    const [lo, hi] = extent(values) as [number, number];
    const span = hi - lo || 4;
    const x = scaleLinear()
      .domain([0, Math.max(1, readings.length - 1)])
      .range([P, W - P]);
    const y = scaleLinear()
      .domain([lo - span * 0.25, hi + span * 0.25])
      .range([H - 18, 12]);
    const path = line<SensorReading>()
      .x((_, i) => x(i))
      .y((r) => y(r.value))
      .curve(curveMonotoneX)(readings);
    return { x, y, path };
  }, [readings]);

  const { x, y, path } = chart;
  const last = readings[readings.length - 1];

  return (
    <svg
      className="trend-chart"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Heart rate readings, ${readings.length} points, latest ${last?.value} bpm at ${time(last?.recorded_at ?? "")}. Values are listed in the table below.`}
    >
      <line x1={P} x2={W - P} y1={H - 18} y2={H - 18} stroke="currentColor" strokeOpacity="0.15" />
      <path d={path ?? ""} fill="none" stroke="var(--apricot)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      {readings.map((r, i) => (
        <circle key={r.id} cx={x(i)} cy={y(r.value)} r={i === readings.length - 1 ? 5 : 3} fill="var(--apricot)" />
      ))}
      {readings.length === 1 && (
        <text x={x(0)} y={y(readings[0].value) - 10} fontSize="11" textAnchor="middle" fill="currentColor">
          {readings[0].value} bpm
        </text>
      )}
      <text x={P} y={H - 4} fontSize="10" fill="currentColor" opacity="0.65">
        {time(readings[0].recorded_at)}
      </text>
      <text x={W - P} y={H - 4} fontSize="10" textAnchor="end" fill="currentColor" opacity="0.65">
        {time(last?.recorded_at ?? "")}
      </text>
    </svg>
  );
}
