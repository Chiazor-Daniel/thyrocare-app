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
    <main className="page" style={{ maxWidth: 560, margin: "0 auto", width: "100%" }}>
      <header className="topbar">
        <Link className="back" href="/records?tab=labs">← Labs</Link>
      </header>
      <h1 className="page-title">{env.demoMode ? "Upload a lab report" : "Add a lab report"}</h1>
      <p className="page-sub">
        {env.demoMode
          ? "Add a photo or PDF. ThyroCare extracts the values, then you check and confirm each one before they count as results."
          : "Attach your report and type in the values it shows. ThyroCare keeps the original unchanged; you check and confirm each value before it counts as a result."}
      </p>
      <div className="wrap">
        {sp.error && <div className="toast toast--error" role="alert">{sp.error}</div>}
        <form action={uploadLab} encType="multipart/form-data" className="sheet form-grid">
          <div className="field">
            <label htmlFor="lab-file">Report file</label>
            <input
              id="lab-file"
              className="input file-picker"
              type="file"
              name="file"
              accept="image/png,image/jpeg,application/pdf"
              required
            />
            <span className="form-help">PNG, JPEG or PDF, up to 10 MB. The original file stays unchanged and encrypted.</span>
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
                <label htmlFor="lab-tsh">TSH, mIU/L</label>
                <input id="lab-tsh" className="input" name="tsh" inputMode="decimal" required />
              </div>
              <div className="field">
                <label htmlFor="lab-ft4">Free T4, pmol/L <span className="muted">(optional)</span></label>
                <input id="lab-ft4" className="input" name="ft4" inputMode="decimal" />
              </div>
              <div className="field">
                <label htmlFor="lab-t3">T3, nmol/L <span className="muted">(optional)</span></label>
                <input id="lab-t3" className="input" name="t3" inputMode="decimal" />
              </div>
            </>
          )}
          <div className="notice-strip">
            <p className="small">{env.demoMode ? "After upload, the extracted values open in a review screen. Confirm or correct them before they appear as lab results." : "After saving, you check each value against the original and confirm it before it appears as a lab result."}</p>
            <p className="tiny">Unconfirmed values remain labelled “Needs review” and are never shown as a confirmed latest result.</p>
          </div>
          <div className="form-actions">
            <button className="btn btn--primary" type="submit" name="action" value="upload">
              {env.demoMode ? "Upload & extract" : "Save report"}
            </button>
            {env.demoMode && (
              <button className="btn btn--secondary" type="submit" name="useSample" value="1" formNoValidate>
                Use sample report
              </button>
            )}
            <Link className="btn btn--ghost" href="/records?tab=labs">Cancel</Link>
          </div>
        </form>
        {env.demoMode && (
          <p className="tiny page-footnote">
            Demo mode: the extractor always returns the synthetic sample values (TSH 3.2, FT4 14.2, T3 1.1, sample 28 Nov). Nothing leaves this device.
          </p>
        )}
      </div>
    </main>
  );
}
