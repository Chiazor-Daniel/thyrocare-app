import RangeBar from "@/components/RangeBar";
import type { LabResultRow } from "@/lib/types";

type Row = Pick<LabResultRow, "id" | "test_code" | "value_text" | "unit" | "ref_text"> &
  Partial<Pick<LabResultRow, "value_num" | "ref_low" | "ref_high">>;

export default function LabTable({ rows }: { rows: Row[] }) {
  const showRange = rows.some((r) => r.value_num != null && r.ref_low != null && r.ref_high != null);
  return (
    <table className="data labs">
      <thead>
        <tr>
          <th>Test</th>
          <th>Result</th>
          {showRange && <th><span className="sr-only">Against range</span></th>}
          <th>Lab range</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id ?? r.test_code}>
            <td>{r.test_code}</td>
            <td className="num" data-label="Result">
              <b>{r.value_text}</b> <small>{r.unit}</small>
            </td>
            {showRange && (
              <td data-label="Against range">
                {r.value_num != null ? <RangeBar value={r.value_num} low={r.ref_low ?? null} high={r.ref_high ?? null} /> : null}
              </td>
            )}
            <td className="muted" data-label="Reference">{r.ref_text}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
