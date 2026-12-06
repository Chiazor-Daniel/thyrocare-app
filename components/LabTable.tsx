export default function LabTable({ rows }: { rows: any[] }) {
  return (
    <table className="data data--stack">
      <thead>
        <tr>
          <th>Test</th>
          <th>Result</th>
          <th>Unit</th>
          <th>Reference</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id ?? r.test_code}>
            <td>{r.test_code}</td>
            <td className="num" data-label="Result">
              <b>{r.value_text}</b>
            </td>
            <td className="num" data-label="Unit">{r.unit}</td>
            <td className="muted" data-label="Reference">{r.ref_text}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
