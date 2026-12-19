import Link from "next/link";
import { saveMedication } from "@/app/actions";
import Toast from "@/components/Toast";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import DoseStrip from "@/components/DoseStrip";
import { fmtDate, fmtTime, getMedication } from "@/lib/queries";

const UNITS = ["mcg", "mg", "g", "ml", "IU"];

export default async function Medications({ searchParams }: { searchParams: Promise<{ toast?: string; error?: string }> }) {
  const u = await requirePatient();
  const sp = await searchParams;
  const med = getMedication(u.id);
  const times: string[] = med ? (JSON.parse(med.times_json) as string[]) : ["07:00"];
  const second = times[1] ?? "";
  const recent = db
    .prepare("SELECT response_status AS s, count(*) AS n FROM (SELECT response_status FROM dose_events WHERE patient_id = ? ORDER BY scheduled_at DESC LIMIT 14) GROUP BY response_status")
    .all(u.id) as { s: string; n: number }[];
  const count = (k: string) => recent.find((r) => r.s === k)?.n ?? 0;
  const strip = db
    .prepare("SELECT response_status, scheduled_at FROM dose_events WHERE patient_id = ? ORDER BY scheduled_at DESC LIMIT 14")
    .all(u.id) as { response_status: string; scheduled_at: string }[];

  const form = (
    <form action={saveMedication} className="form-grid">
      <div className="field">
        <label htmlFor="name">Medicine</label>
        <input id="name" className="input" name="name" defaultValue={med?.name ?? ""} maxLength={120} required placeholder="Levothyroxine" />
      </div>
      <div className="field">
        <label htmlFor="doseValue">Dose</label>
        <div style={{ display: "flex", gap: 10 }}>
          <input
            id="doseValue"
            className="input"
            name="doseValue"
            type="number"
            min="0.001"
            step="any"
            defaultValue={med?.dose_value ?? ""}
            required
            style={{ flex: 1 }}
          />
          <select className="input" name="doseUnit" defaultValue={med?.dose_unit ?? "mcg"} aria-label="Dose unit" style={{ width: 90 }}>
            {UNITS.map((unit) => (
              <option key={unit} value={unit}>
                {unit}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="times">Dose times</label>
        <div className="dose-times">
          <input id="times" className="input" name="times" type="time" defaultValue={times[0] ?? "07:00"} required />
          <input
            className="input"
            name="times"
            type="time"
            defaultValue={second}
            aria-label="Second dose time (optional)"
          />
        </div>
        <span className="form-help">Leave the second time blank if you take it once a day. Times use your profile time zone.</span>
      </div>
      <div className="field">
        <label htmlFor="instructions">Instructions</label>
        <input
          id="instructions"
          className="input"
          name="instructions"
          defaultValue={med?.instructions ?? ""}
          maxLength={300}
          placeholder="With water, before breakfast…"
        />
      </div>
      <div className="form-actions">
        <button className="btn btn--primary" type="submit">
          {med ? "Save medication" : "Add medication"}
        </button>
      </div>
    </form>
  );

  return (
    <main className="page">
      <header className="topbar">
        <Link className="back" href="/thyroid">
          ← Thyroid
        </Link>
      </header>
      <h1 className="page-title">{med ? med.name : "Add your medication"}</h1>
      <p className="page-sub">
        What you take and when. You enter this yourself; it is not a prescription. A clinician you share with can see it.
      </p>
      <div className="wrap wrap--read wrap--aside">
        <Toast msg={sp.toast} />
        {sp.error === "fields" && <div className="toast toast--error">Enter the medicine, a dose and at least one time.</div>}

        <article className="sheet medication-sheet">
          {med ? (
            <>
              <header className="sheet-head">
                <div>
                  <div className="name">{med.name} {med.dose_value} {med.dose_unit}</div>
                  <div className="kind">Current schedule</div>
                </div>
                <div className="date">{times.map(fmtTime).join(" · ")}</div>
              </header>
              <section className="sheet-sec">
                <h2 className="sheet-title">Instructions</h2>
                <p className="sheet-figure">{med.instructions || "No instructions recorded"}</p>
                <p className="tiny" style={{ marginTop: 8 }}>
                  Schedule version {med.schedule_version}
                  {med.start_date ? ` · started ${fmtDate(med.start_date)}` : ""}. Doses already answered stay as recorded.
                </p>
              </section>
              <details className="sheet-edit">
                <summary className="btn btn--secondary btn--small">Change schedule</summary>
                <p className="tiny">Viewing is safe: nothing changes until you save.</p>
                {form}
              </details>
            </>
          ) : (
            <>
              <header className="sheet-head">
                <div>
                  <h2 className="section-title">Set your schedule</h2>
                  <p className="tiny">Add the medicine, dose and time you take it.</p>
                </div>
              </header>
              <div className="sheet-form">{form}</div>
            </>
          )}
        </article>
        <aside className="aside" aria-label="Medication notes">
          {med && (
            <div className="aside-block">
              <h2>Last 14 doses</h2>
              <DoseStrip doses={strip} />
              <div className="aside-stat"><span>Taken</span><b>{count("taken")}</b></div>
              <div className="aside-stat"><span>Delayed</span><b>{count("delayed")}</b></div>
              <div className="aside-stat"><span>Skipped or missed</span><b>{count("skipped") + count("missed")}</b></div>
              <div className="aside-stat"><span>No answer</span><b>{count("unanswered")}</b></div>
            </div>
          )}
          <div className="aside-block">
            <h2>Changing your schedule</h2>
            <p>A change starts a new version. Doses you already answered stay exactly as recorded.</p>
          </div>
          <div className="aside-block">
            <h2>Who sees this</h2>
            <p>Your clinician sees your medication only if you share it with them.</p>
            <Link className="link link--inline" href="/care/access">Manage shared access →</Link>
          </div>
        </aside>
      </div>
    </main>
  );
}
