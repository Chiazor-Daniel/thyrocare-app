"use client";

import { useState } from "react";

const RANGES = [
  { days: 30, label: "1 month" },
  { days: 90, label: "3 months" },
  { days: 365, label: "1 year" },
];
const TYPES = [
  { value: "symptoms", title: "Check-ins", hint: "Symptoms, severity and your notes" },
  { value: "doses", title: "Doses", hint: "Your schedule and every answer" },
  { value: "labs", title: "Lab results", hint: "Values with the lab's own ranges" },
];

/** Two choices and one button: how far back, and what goes on the page. */
export default function PrepareSlip({ appt }: { appt?: number }) {
  const [days, setDays] = useState(90);
  const [types, setTypes] = useState<string[]>(TYPES.map((t) => t.value));
  const toggle = (v: string) => setTypes((p) => (p.includes(v) ? p.filter((x) => x !== v) : [...p, v]));

  return (
    <form className="form-flow" action="/prepare/preview" method="get">
      {appt && <input type="hidden" name="appt" value={appt} />}
      <fieldset className="choice-set">
        <legend>How far back</legend>
        <div className="chips">
          {RANGES.map((r) => (
            <label className="chip-btn chip-radio" key={r.days}>
              <input type="radio" name="days" value={r.days} checked={days === r.days} onChange={() => setDays(r.days)} />
              {r.label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="choice-set">
        <legend>What goes on it</legend>
        {TYPES.map((t) => (
          <label className="toggle" key={t.value}>
            <span><b>{t.title}</b><small>{t.hint}</small></span>
            <input type="checkbox" role="switch" name="types" value={t.value} checked={types.includes(t.value)} onChange={() => toggle(t.value)} />
          </label>
        ))}
      </fieldset>
      <button className="btn btn--primary btn--block" type="submit" disabled={types.length === 0}>
        {types.length ? "Build summary" : "Pick at least one"}
      </button>
    </form>
  );
}
