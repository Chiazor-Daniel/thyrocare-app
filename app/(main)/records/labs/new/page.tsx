import Link from "next/link";
import { uploadLab } from "@/app/actions";
import { requirePatient } from "@/lib/session";
import { env } from "@/lib/env";

export default async function NewLabReport({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  await requirePatient();
  const sp = await searchParams;

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <Link className="back" href="/records?tab=labs">← Labs</Link>
          <h1 className="page-title">Add a lab report</h1>
          <p className="page-sub">{env.demoMode ? "Pick a photo or PDF. We read the values, you check them." : "Attach the report and copy its values. You check them once more before they count."}</p>
        </div>
      </header>
      <div className="wrap wrap--read wrap--form">
        {sp.error && <div className="toast toast--error" role="alert">{sp.error}</div>}
        <form action={uploadLab} className="form-flow">
          <div className="field">
            <label htmlFor="lab-file">Report</label>
            <input id="lab-file" className="input file-picker" type="file" name="file" accept="image/png,image/jpeg,application/pdf" required />
            <span className="form-help">PNG, JPEG or PDF up to 10 MB. Stored encrypted and never changed.</span>
          </div>
          {!env.demoMode && (
            <>
              <div className="field">
                <label htmlFor="lab-date">Sample date</label>
                <input id="lab-date" className="input" type="date" name="sampleDate" max={new Date().toISOString().slice(0, 10)} defaultValue={new Date().toISOString().slice(0, 10)} required />
              </div>
              <div className="field">
                <label htmlFor="lab-name">Laboratory <span className="muted">(optional)</span></label>
                <input id="lab-name" className="input" name="laboratory" maxLength={80} autoComplete="off" />
              </div>
              <div className="field">
                <label htmlFor="lab-tsh">TSH <span className="muted">mIU/L</span></label>
                <input id="lab-tsh" className="input" name="tsh" inputMode="decimal" required />
              </div>
              <div className="field">
                <label htmlFor="lab-ft4">Free T4 <span className="muted">pmol/L</span> <span className="muted">(optional)</span></label>
                <input id="lab-ft4" className="input" name="ft4" inputMode="decimal" />
              </div>
              <div className="field">
                <label htmlFor="lab-t3">T3 <span className="muted">nmol/L</span> <span className="muted">(optional)</span></label>
                <input id="lab-t3" className="input" name="t3" inputMode="decimal" />
              </div>
            </>
          )}
          <div className="stack">
            <button className="btn btn--primary btn--block" type="submit" name="action" value="upload">{env.demoMode ? "Read my report" : "Check the values"}</button>
            {env.demoMode && (
              <button className="btn btn--secondary btn--block" type="submit" name="useSample" value="1" formNoValidate>Try it with a sample report</button>
            )}
          </div>
        </form>
        {env.demoMode && <p className="tiny">In this demo the reader always returns the sample values: TSH 3.2, FT4 14.2, T3 1.1.</p>}
      </div>
    </main>
  );
}
