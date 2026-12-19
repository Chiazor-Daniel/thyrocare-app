import Link from "next/link";
import { notFound } from "next/navigation";
import { confirmLab, correctLab } from "@/app/actions";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/queries";
import LabTable from "@/components/LabTable";
import Toast from "@/components/Toast";
import type { LabFileRow, LabReportRow, LabResultRow } from "@/lib/types";
import { env } from "@/lib/env";

export default async function LabDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ toast?: string }>;
}) {
  const u = await requirePatient();
  const { id } = await params;
  const sp = await searchParams;
  const reportId = Number(id);
  if (!Number.isInteger(reportId)) notFound();

  const report = db.prepare("SELECT * FROM lab_reports WHERE id = ? AND patient_id = ?").get(reportId, u.id) as LabReportRow | undefined;
  if (!report) notFound();

  const current = db.prepare("SELECT * FROM lab_results WHERE report_id = ? AND is_current = 1 ORDER BY id").all(reportId) as LabResultRow[];
  const old = db.prepare("SELECT * FROM lab_results WHERE report_id = ? AND is_current = 0 ORDER BY version DESC, id").all(reportId) as LabResultRow[];
  const files = db.prepare("SELECT * FROM lab_files WHERE report_id = ? ORDER BY version").all(reportId) as LabFileRow[];
  const versions = [...new Set(old.map((r) => r.version))];
  const confirmed = report.extraction_status === "confirmed";

  return (
    <main className="page">
      <header className="topbar">
        <Link className="back" href="/records?tab=labs">
          ← Labs
        </Link>
        <span className="tiny">Version {report.current_result_version}</span>
      </header>
      <h1 className="page-title">Lab report</h1>
      <p className="page-sub">
        Sample {fmtDate(report.sample_date)} · {report.laboratory_name}
      </p>
      <div className="wrap">
        <Toast msg={sp.toast} />

        <article className="sheet lab-sheet">
          <header className="sheet-head">
            <div>
              <h2 className="section-title">Current values</h2>
              <p className="tiny">Check these against the original file before confirming.</p>
            </div>
            <span className={`pill ${confirmed ? "pill--taken" : "pill--info"}`}>{confirmed ? "Patient-confirmed" : "Needs review"}</span>
          </header>
          <div style={{ marginTop: 14 }}>
            <LabTable rows={current} />
          </div>
          {!confirmed && (
            <form action={confirmLab} style={{ marginTop: 14 }} className="stack">
              <input type="hidden" name="reportId" value={report.id} />
              <p className="tiny">
                {env.demoMode ? "The demo extractor read these from the sample report." : "You typed these values from your report."} Check each
                value against the original, then confirm. This records who confirmed; it does not verify the laboratory.
              </p>
              <div className="form-actions">
                <button className="btn btn--primary" type="submit">
                  Confirm these values
                </button>
              </div>
            </form>
          )}

          {files.length > 0 && (
            <section className="sheet-sec">
              <h2 className="sheet-title">Original files</h2>
              {files.map((f) => (
                <div className="row" key={f.id}>
                  <div className="t">
                    <div className="l">
                      {f.filename ?? "Uploaded file"} · v{f.version}
                      {f.is_original ? " (original upload)" : ""}
                    </div>
                    <div className="s">
                      {f.sha256 ? `SHA-256 ${f.sha256.slice(0, 16)}…` : "No digest recorded"}
                    </div>
                  </div>
                  <a className="link" href={`/api/lab-files/${f.id}`} target="_blank" rel="noreferrer">
                    View
                  </a>
                </div>
              ))}
              <p className="tiny" style={{ marginTop: 8 }}>
                Files are never edited. A correction changes the result values only; this file stays exactly as uploaded.
              </p>
            </section>
          )}

          {confirmed && (
            <section className="sheet-sec">
              <h2 className="sheet-title">Correct an extracted value</h2>
              <p className="tiny">Saving a correction creates version {report.current_result_version + 1}. The previous values stay in the history.</p>
              {current.map((r) => (
                <details key={r.id}>
                  <summary className="small" style={{ cursor: "pointer", padding: "6px 0" }}>
                    Correct {r.test_code} (now {r.value_text} {r.unit})
                  </summary>
                  <form action={correctLab} className="spread" style={{ marginTop: 8 }}>
                    <input type="hidden" name="reportId" value={report.id} />
                    <input type="hidden" name="code" value={r.test_code} />
                    <input
                      className="input"
                      name="value"
                      defaultValue={r.value_text ?? ""}
                      inputMode="decimal"
                      aria-label={`${r.test_code} value`}
                      style={{ maxWidth: 160 }}
                      required
                    />
                    <button className="btn btn--secondary btn--small" type="submit">
                      Save correction
                    </button>
                  </form>
                </details>
              ))}
            </section>
          )}

          {versions.length > 0 && (
            <section className="sheet-sec">
              <h2 className="sheet-title">Version history</h2>
              {versions.map((v) => (
                <div key={v} style={{ marginBottom: 10 }}>
                  <div className="tiny" style={{ marginBottom: 4 }}>
                    Version {v} (superseded)
                  </div>
                  <table className="data">
                    <tbody>
                      {old
                        .filter((r) => r.version === v)
                        .map((r) => (
                          <tr key={r.id}>
                            <td>{r.test_code}</td>
                            <td className="num">
                              {r.value_text} {r.unit}
                            </td>
                            <td className="muted">{r.ref_text ? `ref ${r.ref_text}` : ""}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              ))}
              <p className="tiny">Corrections are logged with their version and test code, never the values.</p>
            </section>
          )}
        </article>
      </div>
    </main>
  );
}
