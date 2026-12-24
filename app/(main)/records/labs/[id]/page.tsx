import Link from "next/link";
import { notFound } from "next/navigation";
import { confirmLab, correctLab } from "@/app/actions";
import { requirePatient } from "@/lib/session";
import { db } from "@/lib/db";
import { fmtFullDate } from "@/lib/when";
import LabTable from "@/components/LabTable";
import Toast from "@/components/Toast";
import type { LabFileRow, LabReportRow, LabResultRow } from "@/lib/types";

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

  const next = report.current_result_version + 1;
  return (
    <main className="page">
      <header className="page-head">
        <div>
          <Link className="back" href="/records?tab=labs">← Labs</Link>
          <h1 className="page-title">{confirmed ? fmtFullDate(report.sample_date) : "Do these match your report?"}</h1>
          <p className="page-sub">{confirmed ? report.laboratory_name : `Sample from ${fmtFullDate(report.sample_date)}${report.laboratory_name ? `, ${report.laboratory_name}` : ""}`}</p>
        </div>
      </header>
      <div className="wrap wrap--read">
        <Toast msg={sp.toast} />
        <LabTable rows={current} />

        {!confirmed && (
          <form action={confirmLab} className="row-actions">
            <input type="hidden" name="reportId" value={report.id} />
            <button className="btn btn--primary" type="submit">Yes, they match</button>
            {files[0] && <a className="btn btn--secondary" href={`/api/lab-files/${files[0].id}`} target="_blank" rel="noreferrer">Open my report</a>}
          </form>
        )}

        <details className="fold">
          <summary>{confirmed ? "Correct a value" : "No, fix a value"}</summary>
          <div className="fix-list">
            {current.map((r) => (
              <form action={correctLab} key={r.id}>
                <input type="hidden" name="reportId" value={report.id} />
                <input type="hidden" name="code" value={r.test_code} />
                <label htmlFor={`fix-${r.id}`}>{r.test_code}</label>
                <input id={`fix-${r.id}`} className="input" name="value" defaultValue={r.value_text ?? ""} inputMode="decimal" required />
                <span>{r.unit}</span>
                <button className="btn btn--secondary btn--small" type="submit">Save</button>
              </form>
            ))}
            <p className="tiny">Saves as version {next}. Earlier values stay in the history below.</p>
          </div>
        </details>

        {confirmed && files.length > 0 && (
          <details className="fold">
            <summary>Original file</summary>
            <ul className="plain-list">
              {files.map((f) => (
                <li key={f.id}>
                  <span>{f.filename ?? "Uploaded file"}<small>Stored exactly as you uploaded it{f.sha256 ? `, fingerprint ${f.sha256.slice(0, 12)}` : ""}</small></span>
                  <a className="link link--inline" href={`/api/lab-files/${f.id}`} target="_blank" rel="noreferrer">Open</a>
                </li>
              ))}
            </ul>
          </details>
        )}

        {versions.length > 0 && (
          <details className="fold">
            <summary>Earlier versions</summary>
            <ul className="plain-list">
              {versions.map((v) => (
                <li key={v}>
                  <span>Version {v}</span>
                  <span>{old.filter((r) => r.version === v).map((r) => `${r.test_code} ${r.value_text}`).join(", ")}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </main>
  );
}
