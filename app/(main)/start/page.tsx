import Link from "next/link";
import type { Metadata } from "next";
import { requirePatient } from "@/lib/session";
import { firstRunSteps } from "@/lib/firstRun";

export const metadata: Metadata = { title: "Getting started · ThyroCare" };

export default async function Start() {
  const u = await requirePatient();
  const steps = firstRunSteps(u.id);
  const done = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done);

  return (
    <main className="page">
      <header className="page-head">
        <div>
          {done > 0 && <Link className="back" href="/thyroid">← Home</Link>}
          <h1 className="page-title">{done === 0 ? `Welcome, ${u.display_name.split(" ")[0]}` : done === steps.length ? "You are all set" : "Getting started"}</h1>
          <p className="page-sub">{done === steps.length ? "Your record keeps building from here." : done === 0 ? "Four short steps, in any order. You can stop and come back." : `${done} of ${steps.length} done.`}</p>
        </div>
      </header>
      <div className="wrap wrap--read">
        <div className="steps-meter" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done} aria-label="Setup progress">
          <i style={{ width: `${(done / steps.length) * 100}%` }} />
        </div>
        <ol className="start-steps">
          {steps.map((s, i) => (
            <li key={s.key} className={s.done ? "is-done" : s === next ? "is-next" : undefined}>
              <span className="start-dot" aria-hidden="true">
                {s.done ? "✓" : i + 1}
              </span>
              <div className="start-body">
                <h2>{s.title}</h2>
                {!s.done && <p>{s.why}</p>}
              </div>
              {!s.done && <Link className={`btn btn--small ${s === next ? "btn--primary" : "btn--secondary"}`} href={s.href}>{s.cta}</Link>}
            </li>
          ))}
        </ol>
        <p className="tiny">
          Nobody sees your record until you share it. ThyroCare does not diagnose or advise on doses.
        </p>
      </div>
    </main>
  );
}
