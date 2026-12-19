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
        <span className="tiny">Upload report</span>
      </header>
      <h1 className="page-title">Upload a lab report</h1>
      <p className="page-sub">Add a photo or PDF. ThyroCare extracts the values, then you check and confirm each one before they count as results.</p>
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
          <div className="notice-strip">
            <p className="small">After upload, the extracted values open in a review screen. Confirm or correct them before they appear as lab results.</p>
            <p className="tiny">Unconfirmed values remain labelled “Needs review” and are never shown as a confirmed latest result.</p>
          </div>
          <div className="form-actions">
            <button className="btn btn--primary" type="submit" name="action" value="upload">
              Upload &amp; extract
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
