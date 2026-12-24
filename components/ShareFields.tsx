"use client";

import { useState } from "react";

const DAYS = [
  [1, "1 day"],
  [7, "1 week"],
  [30, "1 month"],
  [90, "3 months"],
] as const;

type Names = { labs: string; files: string; amend?: string };

/**
 * What they see and for how long, ending in one plain sentence of what was just agreed. Shared by a
 * direct grant and a one-time code, so consent always reads the same.
 */
export default function ShareFields({ names, who, proposed = false }: { names: Names; who: string; proposed?: boolean }) {
  const [on, setOn] = useState({ labs: true, files: false, amend: false });
  const [days, setDays] = useState(7);
  const options = [
    { key: "labs" as const, name: names.labs, title: "Lab results", hint: "Values, ranges and trends" },
    { key: "files" as const, name: names.files, title: "Original lab files", hint: "The reports you uploaded" },
    ...(names.amend ? [{ key: "amend" as const, name: names.amend, title: "Changes to my dose schedule", hint: "They can update it; every change is logged" }] : []),
  ];
  const seen = [proposed ? "check-ins and doses" : "your check-ins and doses", on.labs && "lab results", on.files && "original files"].filter(Boolean) as string[];
  const list = seen.length > 1 ? `${seen.slice(0, -1).join(", ")} and ${seen.at(-1)}` : seen[0];
  const word = DAYS.find(([d]) => d === days)![1];

  return (
    <>
      <fieldset className="choice-set">
        <legend>{proposed ? "What you ask to see" : "What they can see"}</legend>
        <div className="toggle toggle--fixed">
          <span><b>Check-ins and doses</b><small>Always included</small></span>
        </div>
        {options.map((o) => (
          <label className="toggle" key={o.key}>
            <span><b>{o.title}</b><small>{o.hint}</small></span>
            <input type="checkbox" role="switch" name={o.name} checked={on[o.key]} onChange={(e) => setOn({ ...on, [o.key]: e.target.checked })} />
          </label>
        ))}
      </fieldset>
      <fieldset className="choice-set">
        <legend>For how long</legend>
        <div className="chips">
          {DAYS.map(([d, label]) => (
            <label className="chip-btn chip-radio" key={d}>
              <input type="radio" name="days" value={d} checked={days === d} onChange={() => setDays(d)} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <p className="agree" aria-live="polite">
        {proposed
          ? `${who} will see ${list} for ${word}, once the patient accepts. The patient can end this at any time.`
          : `${who} will see ${list} for ${word}${on.amend ? ", and can update your dose schedule" : ""}. You can end this at any time.`}
      </p>
    </>
  );
}
