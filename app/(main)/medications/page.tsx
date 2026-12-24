import Link from "next/link";
import { saveMedication } from "@/app/actions";
import Toast from "@/components/Toast";
import { requirePatient } from "@/lib/session";
import { getMedication } from "@/lib/queries";
import { fmtFullDate } from "@/lib/when";

const UNITS = ["mcg", "mg", "g", "ml", "IU"];

export default async function Medications({ searchParams }: { searchParams: Promise<{ toast?: string; error?: string }> }) {
  const u = await requirePatient();
  const sp = await searchParams;
  const med = getMedication(u.id);
  const times: string[] = med ? (JSON.parse(med.times_json) as string[]) : ["07:00"];
  const second = times[1] ?? "";
  const form = (
    <form action={saveMedication} className="form-flow">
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
        <label htmlFor="times">When you take it</label>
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
        <span className="form-help">Leave the second one empty if you take it once a day.</span>
      </div>
      <div className="field">
        <label htmlFor="instructions">Instructions <span className="muted">(optional)</span></label>
        <input
          id="instructions"
          className="input"
          name="instructions"
          defaultValue={med?.instructions ?? ""}
          maxLength={300}
          placeholder="With water, before breakfast…"
        />
      </div>
      <button className="btn btn--primary btn--block" type="submit">{med ? "Save schedule" : "Add medication"}</button>
    </form>
  );

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <Link className="back" href={med ? "/records?tab=medication" : "/thyroid"}>← {med ? "Medication" : "Home"}</Link>
          <h1 className="page-title">{med ? "Change your schedule" : "Add your medication"}</h1>
          <p className="page-sub">{med ? "Copy it from your prescription. Doses you already answered stay as they are." : "Copy it from your prescription, exactly as written."}</p>
        </div>
      </header>
      <div className="wrap wrap--read wrap--form">
        <Toast msg={sp.toast} />
        {sp.error === "fields" && <div className="toast toast--error" role="alert">Enter the medicine, a dose and at least one time.</div>}
        {form}
        {med && (
          <p className="tiny">
            This is version {med.schedule_version}{med.start_date ? `, in use since ${fmtFullDate(med.start_date)}` : ""}. Saving starts version {med.schedule_version + 1}. ThyroCare never suggests a dose; ask your clinician or pharmacist.
          </p>
        )}
      </div>
    </main>
  );
}
