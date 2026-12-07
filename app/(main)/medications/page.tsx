import Link from "next/link";
import { saveMedication } from "@/app/actions";
import Toast from "@/components/Toast";
import { requirePatient } from "@/lib/session";
import { fmtDate, fmtTime, getMedication } from "@/lib/queries";

const UNITS = ["mcg", "mg", "g", "ml", "IU"];

export default async function Medications({ searchParams }: { searchParams: Promise<{ toast?: string; error?: string }> }) {
  const u = await requirePatient();
  const sp = await searchParams;
  const med = getMedication(u.id);
  const times: string[] = med ? (JSON.parse(med.times_json) as string[]) : ["07:00"];
  const second = times[1] ?? "";

  const form = (
    <form action={saveMedication} className={med ? "form-grid" : "card form-grid"} style={{ marginTop: med ? 12 : 14 }}>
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
        <div style={{ display: "flex", gap: 10 }}>
          <input id="times" className="input" name="times" type="time" defaultValue={times[0] ?? "07:00"} required style={{ flex: 1 }} />
          <input
            className="input"
            name="times"
            type="time"
            defaultValue={second}
            aria-label="Second dose time (optional)"
            style={{ flex: 1 }}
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
      <button className="btn btn--primary btn--block" type="submit">
        {med ? "Save medication" : "Add medication"}
      </button>
    </form>
  );

  return (
    <main className="page" style={{ maxWidth: 560, margin: "0 auto", width: "100%" }}>
      <header className="topbar">
        <div>
          <div className="brand">ThyroCare</div>
          <div className="who">Medication</div>
        </div>
        <Link className="btn btn--ghost" href="/thyroid">
          Back
        </Link>
      </header>
      <h1 className="page-title">{med ? med.name : "Add your medication"}</h1>
      <p className="page-sub">
        What you take and when. You enter this yourself; it is not a prescription. A clinician you share with can see it.
      </p>
      <div className="wrap">
        <Toast msg={sp.toast} />
        {sp.error === "fields" && <div className="toast toast--error">Enter the medicine, a dose and at least one time.</div>}

        {med ? (
          <>
            <section className="card">
              <span className="card-title">Current schedule</span>
              <div className="row">
                <div className="t">
                  <div className="l">
                    {med.name} {med.dose_value} {med.dose_unit}
                  </div>
                  <div className="s">{med.instructions || "No instructions recorded"}</div>
                </div>
                <div className="v">{times.map(fmtTime).join(" · ")}</div>
              </div>
              <p className="tiny" style={{ marginTop: 8 }}>
                Schedule version {med.schedule_version}
                {med.start_date ? ` · started ${fmtDate(med.start_date)}` : ""}. Doses already answered stay as recorded.
              </p>
            </section>

            <details className="card" style={{ marginTop: 14 }}>
              <summary className="card-title">Change schedule</summary>
              <p className="tiny" style={{ marginTop: 4 }}>
                Viewing is safe: nothing changes until you save.
              </p>
              {form}
            </details>
          </>
        ) : (
          form
        )}
      </div>
    </main>
  );
}
