import Link from "next/link";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import { SEVERITIES } from "@/lib/symptoms";
import { RED_FLAG_LABEL } from "@/lib/red-flags";
import type { SymptomEntryRow, SymptomItemRow } from "@/lib/types";

const part = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleDateString("en-GB", opts);

export default async function Journal() {
  const u = await requirePatient();
  const entries = db
    .prepare("SELECT * FROM symptom_entries WHERE patient_id = ? ORDER BY captured_at DESC")
    .all(u.id) as SymptomEntryRow[];
  const items = entries.length
    ? (db
        .prepare(`SELECT * FROM symptom_items WHERE entry_id IN (${entries.map(() => "?").join(",")})`)
        .all(...entries.map((e) => e.id)) as SymptomItemRow[])
    : [];

  return (
    <main className="page">
      <header className="topbar">
        <div className="brand">ThyroCare</div>
        <Link className="btn btn--secondary btn--small" href="/check-in">
          New check-in
        </Link>
      </header>
      <h1 className="page-title">Journal</h1>
      <p className="page-sub">What you recorded, in your own words.</p>
      <div className="wrap wrap--read">
        {entries.length === 0 ? (
          <p className="j-empty">
            Nothing here yet. <Link href="/check-in">Start your first check-in</Link> and it will appear on this page.
          </p>
        ) : (
          <ol className="journal">
            {entries.map((e) => {
              const its = items.filter((i) => i.entry_id === e.id);
              const d = new Date(e.captured_at);
              const day = d.getDate();
              const month = part(e.captured_at, { month: "short" });
              const weekday = part(e.captured_at, { weekday: "short" });
              const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
              const year = d.getFullYear() === new Date().getFullYear() ? "" : String(d.getFullYear());
              return (
                <li className="journal-entry" key={e.id}>
                  <h2 className="j-date" aria-label={`${weekday} ${day} ${month} ${year}`}>
                    <b>{day}</b>
                    <span>{month}</span>
                  </h2>
                  <div className="j-body">
                    <p className="j-meta">
                      {weekday}
                      <i>·</i>
                      {time}
                      {year && (
                        <>
                          <i>·</i>
                          {year}
                        </>
                      )}
                    </p>
                    {e.red_flag_level && RED_FLAG_LABEL[e.red_flag_level] && (
                      <span className={`j-flag j-flag--${e.red_flag_level}`}>{RED_FLAG_LABEL[e.red_flag_level]}</span>
                    )}
                    <ul className="j-symptoms">
                      {its.length === 0 && <li className="j-none">No symptoms recorded.</li>}
                      {its.map((i) => (
                        <li className="j-symptom" key={i.id}>
                          <div>
                            <div className="j-name">{i.label ? i.label.charAt(0).toUpperCase() + i.label.slice(1) : ""}</div>
                            {(i.onset_text || i.duration_text) && (
                              <div className="j-detail">
                                {[i.onset_text && `Onset ${i.onset_text}`, i.duration_text && `Lasting ${i.duration_text}`]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </div>
                            )}
                          </div>
                          <Severity value={i.severity} />
                        </li>
                      ))}
                    </ul>
                    {e.context_text && <p className="j-detail">Context: {e.context_text}</p>}
                    {e.note && <p className="j-note">“{e.note}”</p>}
                  </div>
                </li>
              );
            })}
          </ol>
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
