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

  const since = new Date(new Date().getTime() - 30 * 864e5).toISOString();
  const recent = entries.filter((e) => e.captured_at >= since);
  const recentIds = new Set(recent.map((e) => e.id));
  const tally = new Map<string, number>();
  for (const i of items) if (recentIds.has(i.entry_id) && i.label) tally.set(i.label, (tally.get(i.label) ?? 0) + 1);
  const top = [...tally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const flagged = recent.filter((e) => e.red_flag_level && e.red_flag_level !== "none").length;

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
      <div className="wrap wrap--read wrap--aside">
        <div>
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
        <aside className="aside aside--desktop" aria-label="Journal summary">
          <div className="aside-block">
            <h2>Last 30 days</h2>
            <div className="aside-stat"><span>Check-ins</span><b>{recent.length}</b></div>
            <div className="aside-stat"><span>With warning signs</span><b>{flagged}</b></div>
            {top.length > 0 && (
              <>
                <h2 style={{ marginTop: 16 }}>Reported most</h2>
                {top.map(([label, n]) => (
                  <div className="aside-stat" key={label}>
                    <span>{label.charAt(0).toUpperCase() + label.slice(1)}</span>
                    <b>{n}×</b>
                  </div>
                ))}
              </>
            )}
          </div>
          <div className="aside-block">
            <h2>Who sees this</h2>
            <p>Only you, until you share. Your clinician sees check-ins only if you include them.</p>
            <Link className="link link--inline" href="/care/access">Manage shared access →</Link>
          </div>
        </aside>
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
