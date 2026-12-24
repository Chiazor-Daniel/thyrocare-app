import Link from "next/link";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import HealthTimeline from "@/components/HealthTimeline";
import { patientTimezone } from "@/lib/queries";
import { healthTimeline } from "@/lib/timeline";
import { fmtClock, when } from "@/lib/when";
import { SEVERITIES } from "@/lib/symptoms";
import { RED_FLAG_LABEL } from "@/lib/red-flags";
import type { SymptomEntryRow, SymptomItemRow } from "@/lib/types";

export default async function Timeline() {
  const u = await requirePatient();
  const tz = patientTimezone(u.id);
  const entries = db
    .prepare("SELECT * FROM symptom_entries WHERE patient_id = ? ORDER BY captured_at DESC")
    .all(u.id) as SymptomEntryRow[];
  const items = entries.length
    ? (db
        .prepare(`SELECT * FROM symptom_items WHERE entry_id IN (${entries.map(() => "?").join(",")})`)
        .all(...entries.map((e) => e.id)) as SymptomItemRow[])
    : [];
  const months: { name: string; entries: SymptomEntryRow[] }[] = [];
  for (const e of entries) {
    const name = when(e.captured_at, tz, { month: "long", year: "numeric" });
    if (months.at(-1)?.name === name) months.at(-1)!.entries.push(e);
    else months.push({ name, entries: [e] });
  }

  return (
    <main className="page page--full">
      <header className="page-head">
        <div>
          <h1 className="page-title">Timeline</h1>
          <p className="page-sub">Your labs, symptoms and doses side by side.</p>
        </div>
        <Link className="btn btn--primary btn--small" href="/check-in">New check-in</Link>
      </header>
      <div className="wrap">
        <HealthTimeline data={healthTimeline(u.id)} />

        {entries.length > 0 && (
          <section className="entries" aria-labelledby="entries-heading">
            <h2 id="entries-heading" className="section-title">Your check-ins</h2>
            {months.map((m, i) => (
              <details key={m.name} className="month" open={i < 2}>
                <summary>
                  {m.name} <span>{m.entries.length}</span>
                </summary>
                <ol className="journal">
                  {m.entries.map((e) => {
                    const its = items.filter((x) => x.entry_id === e.id);
                    return (
                      <li className="journal-entry" key={e.id}>
                        <h3 className="j-date">
                          <b>{when(e.captured_at, tz, { day: "numeric" })}</b>
                          <span>{when(e.captured_at, tz, { weekday: "short" })}</span>
                        </h3>
                        <div className="j-body">
                          {e.red_flag_level && RED_FLAG_LABEL[e.red_flag_level] && (
                            <span className={`j-flag j-flag--${e.red_flag_level}`}>{RED_FLAG_LABEL[e.red_flag_level]}</span>
                          )}
                          <ul className="j-symptoms">
                            {its.length === 0 && <li className="j-none">No symptoms</li>}
                            {its.map((x) => (
                              <li className="j-symptom" key={x.id}>
                                <div>
                                  <div className="j-name">{x.label ? x.label.charAt(0).toUpperCase() + x.label.slice(1) : ""}</div>
                                  {(x.onset_text || x.duration_text) && (
                                    <div className="j-detail">
                                      {[x.onset_text && `Started ${x.onset_text.toLowerCase()}`, x.duration_text && `lasting ${x.duration_text.toLowerCase()}`]
                                        .filter(Boolean)
                                        .join(", ")}
                                    </div>
                                  )}
                                </div>
                                <Severity value={x.severity} />
                              </li>
                            ))}
                          </ul>
                          {e.context_text && <p className="j-detail">{e.context_text}</p>}
                          {e.note && <p className="j-note">“{e.note}”</p>}
                          <p className="j-meta">{fmtClock(e.captured_at, tz)}{e.source === "voice transcription" ? " · spoken" : ""}</p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </details>
            ))}
          </section>
        )}
      </div>
    </main>
  );
}

function Severity({ value }: { value: string | null }) {
  const level = value ? (SEVERITIES as readonly string[]).indexOf(value) : -1;
  return (
    <span className="sev" role="img" aria-label={`Severity: ${value ?? "not recorded"}`}>
      {SEVERITIES.map((s, i) => (
        <i key={s} className={i <= level ? "on" : undefined} />
      ))}
      <b>{value}</b>
    </span>
  );
}
