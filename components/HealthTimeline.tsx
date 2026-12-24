"use client";

import { curveMonotoneX, extent, line, scaleLinear, scaleLog, scaleUtc } from "d3";
import { useMemo, useState } from "react";
import Icon from "@/components/Icon";
import { useWidth } from "@/components/useWidth";
import {
  DAY,
  LEVEL,
  dosesBefore,
  near,
  nearestStop,
  rangeWord,
  stops,
  topSymptoms,
  wantsLog,
  weeklyDoses,
  type TimelineData,
} from "@/lib/timeline-view";

const RANGES = [
  { key: "1m", label: "1 month", short: "1M", days: 31 },
  { key: "3m", label: "3 months", short: "3M", days: 92 },
  { key: "all", label: "All", short: "All", days: 0 },
] as const;

const LAB_H = 148;
const ROW_H = 24;
const DOSE_H = 30;
const HEAD = 26;

/**
 * Labs, symptoms and doses on one time axis, so "what happened before that result" is a glance, not a
 * search. Point, tap or use the arrow keys to stop at a moment; the panel below reads it out in words.
 * It shows what was recorded side by side and never says one thing caused another.
 */
export default function HealthTimeline({ data, subject = "you" }: { data: TimelineData; subject?: "you" | "patient" }) {
  const [box, width] = useWidth<HTMLDivElement>(720, 280);
  const [range, setRange] = useState<(typeof RANGES)[number]["key"]>("all");
  const [code, setCode] = useState(data.labs[0]?.code ?? "");
  const [picked, setPicked] = useState<number | null>(null);

  const lab = data.labs.find((l) => l.code === code) ?? data.labs[0];
  const small = width < 560;
  const left = small ? 0 : 128;
  const right = small ? 30 : 34;

  const view = useMemo(() => {
    const first = Math.min(
      data.now - 31 * DAY,
      ...data.labs.flatMap((l) => l.points.map((p) => p.t)),
      ...data.checkins.map((c) => c.t)
    );
    const days = RANGES.find((r) => r.key === range)!.days;
    const from = days ? data.now - days * DAY : first - 6 * DAY;
    const x = scaleUtc().domain([from, data.now + (data.now - from) * 0.02]).range([left + 8, width - right]);
    const shown = data.checkins.filter((c) => c.t >= from);
    return { from, x, shown, rows: topSymptoms(shown), moments: stops(data, from) };
  }, [data, range, width, left, right]);

  const { from, x, shown, rows, moments } = view;
  const active = moments.length ? Math.min(picked ?? moments.length - 1, moments.length - 1) : -1;
  const t = active >= 0 ? moments[active]! : null;

  const pts = lab?.points.filter((p) => p.t >= from) ?? [];
  const labTop = HEAD;
  const labH = lab ? LAB_H : 0;
  const symTop = labTop + labH + (lab ? 34 : 0);
  const symH = Math.max(1, rows.length) * (small ? ROW_H + 12 : ROW_H);
  const doseTop = symTop + symH + 32;
  const H = doseTop + DOSE_H + 28;
  const rowY = (i: number) => symTop + (small ? i * (ROW_H + 12) + 24 : i * ROW_H + ROW_H / 2);

  const [lo, hi] = extent([...(lab?.points.map((p) => p.value) ?? [0]), lab?.refLow ?? 0, lab?.refHigh ?? 1]) as [number, number];
  const log = lab ? wantsLog(lab.code, lab.points.map((p) => p.value), lab.refLow) : false;
  const y = log
    ? // Whole pixels: Math.log differs in its last digit between Node and browsers, which breaks hydration.
      scaleLog().domain([Math.min(...lab!.points.map((p) => p.value)) * 0.7, hi * 1.15]).rangeRound([labTop + labH, labTop + 16])
    : scaleLinear().domain([Math.min(0, lo), hi * 1.08]).range([labTop + labH, labTop + 16]);
  const path = line<{ t: number; value: number }>().x((p) => x(p.t)).y((p) => y(p.value)).curve(curveMonotoneX)(pts);

  const dayPx = x(new Date(data.now)) - x(new Date(data.now - DAY));
  const daily = dayPx >= 5;
  const doses = data.doses.filter((d) => d.t >= from);
  const weeks = daily ? [] : weeklyDoses(doses);

  const fmt = (ms: number, o: Intl.DateTimeFormatOptions) => new Date(ms).toLocaleDateString("en-GB", { ...o, timeZone: data.tz });
  const ticks = x.ticks(small ? 4 : 7);

  const go = (i: number) => setPicked(Math.max(0, Math.min(moments.length - 1, i)));
  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!moments.length) return;
    const r = e.currentTarget.getBoundingClientRect();
    go(nearestStop(moments, x.invert(((e.clientX - r.left) / r.width) * width).getTime()));
  };
  const keys = (e: React.KeyboardEvent) => {
    const next = { ArrowLeft: active - 1, ArrowRight: active + 1, Home: 0, End: moments.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    go(next);
  };

  const read = t === null ? null : readout(data, t);
  const spoken = read ? [fmt(t!, { day: "numeric", month: "long" }), ...read.labs.map((l) => l.text), ...read.checkins.map((c) => c.text)].join(". ") : "";

  if (!data.labs.length && !data.checkins.length)
    return (
      <p className="empty-state">
        {subject === "you" ? "Your timeline starts with your first check-in or lab result." : "Nothing has been recorded yet."}
      </p>
    );

  return (
    <div className="tl" ref={box}>
      <div className="tl-bar">
        <div className="chips" role="group" aria-label="Time range">
          {RANGES.map((r) => (
            <button key={r.key} type="button" className="chip-btn" aria-pressed={range === r.key} aria-label={r.label} onClick={() => { setRange(r.key); setPicked(null); }}>
              {small ? r.short : r.label}
            </button>
          ))}
        </div>
        {data.labs.length > 1 && (
          <div className="chips" role="group" aria-label="Lab test shown">
            {data.labs.map((l) => (
              <button key={l.code} type="button" className="chip-btn" aria-pressed={lab?.code === l.code} onClick={() => setCode(l.code)}>
                {l.code}
              </button>
            ))}
          </div>
        )}
      </div>

      <svg
        className="tl-svg"
        width={width}
        height={H}
        viewBox={`0 0 ${width} ${H}`}
        role="slider"
        tabIndex={0}
        aria-label="Health timeline. Use the left and right arrow keys to move between moments."
        aria-valuemin={0}
        aria-valuemax={Math.max(0, moments.length - 1)}
        aria-valuenow={Math.max(0, active)}
        aria-valuetext={spoken}
        onPointerDown={pick}
        onPointerMove={(e) => (e.pointerType === "mouse" || e.buttons > 0) && pick(e)}
        onKeyDown={keys}
      >
        {ticks.map((d) => (
          <g key={d.getTime()}>
            <line x1={x(d)} x2={x(d)} y1={HEAD - 6} y2={H - 24} className="tl-grid" />
            <text x={x(d)} y={H - 7} className="tl-tick" textAnchor="middle">
              {fmt(d.getTime(), range === "1m" ? { day: "numeric", month: "short" } : { month: "short" })}
            </text>
          </g>
        ))}

        {lab && (
          <g>
            <text x={0} y={small ? HEAD - 10 : labTop + 26} className="tl-lane">
              {lab.code} <tspan className="tl-unit">{lab.unit}{log && small ? ", log scale" : ""}</tspan>
            </text>
            {log && !small && <text x={0} y={labTop + 44}>log scale</text>}
            {lab.refLow !== null && lab.refHigh !== null && (
              <>
                <rect x={left + 8} width={width - right - left - 8} y={y(lab.refHigh)} height={Math.max(2, y(lab.refLow) - y(lab.refHigh))} className="tl-band" />
                <text x={width - right + 5} y={y(lab.refHigh) + 4} className="tl-ref">{lab.refHigh}</text>
                <text x={width - right + 5} y={y(lab.refLow) + 4} className="tl-ref">{lab.refLow}</text>
              </>
            )}
            <path d={path ?? ""} className="tl-line" />
            {pts.length === 0 && (
              <text x={(left + width - right) / 2} y={labTop + labH / 2} textAnchor="middle" className="tl-none">No {lab.code} result in this period</text>
            )}
            {pts.map((p) => {
              const ok = rangeWord(p.value, lab.refLow, lab.refHigh) === "in range";
              const on = t !== null && near(p.t, t);
              return (
                <g key={p.t}>
                  <circle cx={x(p.t)} cy={y(p.value)} r={on ? 7 : 5} className={ok ? "tl-pt tl-pt--ok" : "tl-pt"} />
                  <text x={x(p.t)} y={y(p.value) - 12} textAnchor="middle" className={on ? "tl-val tl-val--on" : "tl-val"}>{p.text}</text>
                </g>
              );
            })}
          </g>
        )}

        {small && <text x={0} y={symTop - 6} className="tl-lane">Symptoms</text>}
        {rows.map((label, i) => (
          <g key={label}>
            <line x1={left + 8} x2={width - right} y1={rowY(i)} y2={rowY(i)} className="tl-row" />
            <text x={0} y={small ? rowY(i) - 12 : rowY(i) + 4} className="tl-sym">{label}</text>
          </g>
        ))}
        {rows.length === 0 && <text x={left + 8} y={symTop + 14} className="tl-none">No symptoms reported in this period</text>}
        {shown.flatMap((c) =>
          c.items.map((s) => {
            const i = rows.indexOf(s.label);
            const level = LEVEL[s.severity ?? ""] ?? 1;
            return i < 0 ? null : (
              <circle key={`${c.t}-${s.label}`} cx={x(c.t)} cy={rowY(i)} r={2.5 + level * 2} className={`tl-dot tl-dot--${level}${t !== null && near(c.t, t) ? " tl-dot--on" : ""}`} />
            );
          })
        )}

        <text x={0} y={small ? doseTop - 8 : doseTop + DOSE_H / 2 + 4} className="tl-lane">Doses</text>
        {daily
          ? doses.map((d) => (
              <rect key={d.t} x={x(d.t) - Math.min(10, dayPx * 0.7) / 2} y={doseTop} width={Math.min(10, dayPx * 0.7)} height={DOSE_H} rx={2.5} className={`tl-dose tl-dose--${d.status}`} />
            ))
          : weeks.map((w) => {
              const all = w.taken + w.other + w.unanswered;
              const h = (w.taken / all) * DOSE_H;
              const wPx = Math.max(3, dayPx * 7 - 2);
              return (
                <g key={w.t}>
                  <rect x={x(w.t)} y={doseTop} width={wPx} height={DOSE_H} rx={2} className="tl-dose tl-dose--rest" />
                  <rect x={x(w.t)} y={doseTop + DOSE_H - h} width={wPx} height={h} rx={2} className="tl-dose tl-dose--taken" />
                </g>
              );
            })}
        {doses.length === 0 && <text x={left + 8} y={doseTop + 19} className="tl-none">No doses in this period</text>}

        {data.changes.filter((c) => c.t >= from).map((c) => (
          <line key={c.t} x1={x(c.t)} x2={x(c.t)} y1={HEAD - 6} y2={doseTop + DOSE_H} className="tl-change" />
        ))}
        {t !== null && <line x1={x(t)} x2={x(t)} y1={HEAD - 8} y2={doseTop + DOSE_H + 4} className="tl-cursor" />}
      </svg>

      {read && t !== null && (
        <div className="tl-read" aria-live="off">
          <div className="tl-read-head">
            <button type="button" className="icon-btn" aria-label="Earlier moment" title="Earlier" disabled={active === 0} onClick={() => go(active - 1)}><Icon name="chevronLeft" /></button>
            <h3>{fmt(t, { weekday: "short", day: "numeric", month: "long", year: "numeric" })}</h3>
            <button type="button" className="icon-btn" aria-label="Later moment" title="Later" disabled={active === moments.length - 1} onClick={() => go(active + 1)}><Icon name="chevronRight" /></button>
          </div>
          {read.changes.map((c) => <p key={c} className="tl-read-change">{c}</p>)}
          {read.labs.length > 0 && (
            <ul className="tl-read-labs">
              {read.labs.map((l) => (
                <li key={l.code}>
                  <span>{l.code}</span>
                  <b>{l.value}</b>
                  {l.word && <em className={l.word === "in range" ? "ok" : "out"}>{l.word}</em>}
                  {l.was && <small>was {l.was}</small>}
                </li>
              ))}
            </ul>
          )}
          {read.checkins.map((c) => (
            <div key={c.text} className="tl-read-check">
              <p>{c.text}</p>
              {c.note && <q>{c.note}</q>}
            </div>
          ))}
          <p className="tl-read-doses">{read.doses}</p>
        </div>
      )}
    </div>
  );
}

function readout(data: TimelineData, t: number) {
  const d = dosesBefore(data.doses, t);
  return {
    changes: data.changes.filter((c) => near(c.t, t)).map((c) => c.label),
    labs: data.labs.flatMap((l) => {
      const i = l.points.findIndex((p) => near(p.t, t));
      const p = l.points[i];
      if (!p) return [];
      const word = rangeWord(p.value, l.refLow, l.refHigh);
      return [{ code: l.code, value: `${p.text} ${l.unit}`, word, was: l.points[i - 1]?.text ?? null, text: `${l.code} ${p.text} ${l.unit}${word ? `, ${word}` : ""}` }];
    }),
    checkins: data.checkins
      .filter((c) => near(c.t, t))
      .map((c) => ({
        note: c.note,
        text: c.items.length ? c.items.map((i) => (i.severity ? `${i.label} (${i.severity.toLowerCase()})` : i.label)).join(", ") : "Checked in with no symptoms",
      })),
    doses: d.total
      ? `Two weeks before: ${d.taken} of ${d.total} doses taken${d.unanswered ? `, ${d.unanswered} not answered` : ""}.`
      : "No doses were being tracked in the two weeks before.",
  };
}
