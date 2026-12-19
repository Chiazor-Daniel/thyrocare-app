"use client";

import Link from "next/link";
import { useState } from "react";

const RANGES = [
  { days: 30, label: "Last 30 days" },
  { days: 90, label: "Last 90 days" },
  { days: 365, label: "Last year" },
];

const TYPES = [
  { value: "symptoms", label: "Symptom check-ins", noun: "check-ins" },
  { value: "doses", label: "Medication responses", noun: "dose responses" },
  { value: "labs", label: "Lab results, with units and ranges", noun: "lab results" },
];

type NextVisit = {
  dateLabel: string;
  clinician?: string | null;
  note?: string | null;
  summaryHref: string;
};

export default function PrepareSlip({ name, nextVisit }: { name: string; nextVisit?: NextVisit }) {
  const [days, setDays] = useState(90);
  const [types, setTypes] = useState<string[]>(TYPES.map((t) => t.value));

  const toggle = (value: string) =>
    setTypes((p) => (p.includes(value) ? p.filter((x) => x !== value) : [...p, value]));

  const to = new Date();
  const from = new Date(to.getTime() - days * 864e5);
  const fmt = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const included = TYPES.filter((t) => types.includes(t.value)).map((t) => t.noun);
  const summary =
    included.length > 1
      ? `${included.slice(0, -1).join(", ")} and ${included[included.length - 1]}`
      : included[0] ?? "";

  return (
    <form className="sheet slip" action="/prepare/preview" method="get">
      <header className="sheet-head">
        <div>
          <div className="name">{name}</div>
          <div className="kind">Visit summary</div>
        </div>
        <div className="date">For your next appointment</div>
      </header>

      <div className="sheet-context">
        <div>
          <span className="slip-label">Next visit</span>
          {nextVisit ? (
            <>
              <p className="visit-date">{nextVisit.dateLabel}</p>
              <p className="tiny">
                {nextVisit.clinician ? `With ${nextVisit.clinician}` : "No clinician selected"}
                {nextVisit.note ? ` · ${nextVisit.note}` : ""}
              </p>
            </>
          ) : (
            <p className="small muted">No visit scheduled yet. You can still build and print a summary now.</p>
          )}
        </div>
        <div className="sheet-context-actions">
          {nextVisit && (
            <Link className="btn btn--secondary btn--small" href={nextVisit.summaryHref}>
              Summary for this visit
            </Link>
          )}
          <Link className="btn btn--ghost btn--small" href="/prepare/visits">
            {nextVisit ? "Manage visits" : "Add a visit"}
          </Link>
        </div>
      </div>

      <div className="slip-fields">
        <section className="slip-field">
          <span className="slip-label">Period</span>
          <p className="slip-value">
            {fmt(from)} – {fmt(to)}
            <span> · {days === 365 ? "last year" : `${days} days`}</span>
          </p>
          <div className="slip-choices" role="radiogroup" aria-label="Date range">
            {RANGES.map((r) => (
              <label className="slip-choice" key={r.days}>
                <input
                  type="radio"
                  name="days"
                  value={r.days}
                  checked={days === r.days}
                  onChange={() => setDays(r.days)}
                />
                <span>{r.label}</span>
              </label>
            ))}
          </div>
        </section>

        <section className="slip-field">
          <span className="slip-label">Included</span>
          <p className="slip-value">
            {summary ? `${days === 365 ? "A year" : `${days} days`} of ${summary}` : "Nothing selected yet"}
          </p>
          <div className="slip-choices slip-choices--stack">
            {TYPES.map((t) => (
              <label className="slip-choice" key={t.value}>
                <input
                  type="checkbox"
                  name="types"
                  value={t.value}
                  checked={types.includes(t.value)}
                  onChange={() => toggle(t.value)}
                />
                <span>{t.label}</span>
              </label>
            ))}
          </div>
        </section>

        <section className="slip-field">
          <span className="slip-label">Prepared by</span>
          <p className="slip-value">{name}</p>
        </section>
      </div>

      <footer className="slip-foot">
        <p className="tiny">
          {types.length
            ? "A one-page summary built from your own records. Nothing is sent until you share it."
            : "Pick at least one kind of record to include."}
        </p>
        <button className="btn btn--primary btn--block" type="submit" disabled={types.length === 0}>
          Open summary
        </button>
      </footer>
    </form>
  );
}
