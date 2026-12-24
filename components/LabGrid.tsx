import type { LabReportRow, LabResultRow } from "@/lib/types";
import { rangeWord } from "@/lib/timeline-view";
import { fmtFullDate } from "@/lib/when";

/**
 * Every result in one grid, newest first: a clinician compares across dates, not one report at a time.
 * Values outside the lab's own range carry a word as well as a colour.
 */
export default function LabGrid({ reports, results }: { reports: LabReportRow[]; results: LabResultRow[] }) {
  const tests = [...new Set(results.map((r) => r.test_code))];
  return (
    <div className="lab-grid" tabIndex={0} role="region" aria-label="Lab results by date">
      <table>
        <thead>
          <tr>
            <th scope="col">Test</th>
            {reports.map((r) => <th scope="col" key={r.id}>{fmtFullDate(r.sample_date)}</th>)}
          </tr>
        </thead>
        <tbody>
          {tests.map((code) => {
            const latest = reports.map((r) => results.find((x) => x.report_id === r.id && x.test_code === code)).find(Boolean);
            return (
              <tr key={code}>
                <th scope="row">{code}<small>{latest?.unit}{latest?.ref_text ? `, ${latest.ref_text}` : ""}</small></th>
                {reports.map((r) => {
                  const x = results.find((y) => y.report_id === r.id && y.test_code === code);
                  if (!x) return <td key={r.id}><span className="sr-only">Not tested</span></td>;
                  const word = x.value_num === null ? null : rangeWord(x.value_num, x.ref_low, x.ref_high);
                  return (
                    <td key={r.id} className={word && word !== "in range" ? "out" : undefined}>
                      <b>{x.value_text}</b>
                      {x.unit !== latest?.unit && <small>{x.unit}</small>}
                      {!x.confirmed_at ? <small>not confirmed</small> : word && word !== "in range" ? <small>{word.replace(" range", "")}</small> : null}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
