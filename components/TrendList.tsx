import TrendChart from "@/components/TrendChart";
import TrendTabs from "@/components/TrendTabs";
import RangeBar from "@/components/RangeBar";
import { fmtDate, type Trend } from "@/lib/queries";

/** One chart per test (with its table), grouped by unit. Only confirmed results are plotted. */
export default function TrendList({ trends, title = "Trends" }: { trends: Trend[]; title?: string }) {
  const byCode = new Map<string, Trend[]>();
  for (const t of trends) byCode.set(t.code, [...(byCode.get(t.code) ?? []), t]);
  if (byCode.size === 0) return null;
  return (
    <section aria-label={title}>
      {(() => {
        const panels = [...byCode.entries()].map(([code, groups]) => {
        const units = [...new Set(groups.map((g) => g.unit))];
        const all = groups.flatMap((g) => g.points.map((p) => ({ ...p, unit: g.unit }))).sort((a, b) => (a.date < b.date ? -1 : 1));
        const table = (
          <table className="data" style={{ marginTop: 8 }}>
            <thead>
              <tr>
                <th>Date</th>
                <th>Result</th>
                <th>Unit</th>
              </tr>
            </thead>
            <tbody>
              {all.map((p) => (
                <tr key={`${p.date}-${p.unit}`}>
                  <td>{fmtDate(p.date)}</td>
                  <td className="num">
                    <b>{p.valueText}</b>
                  </td>
                  <td className="num">{p.unit}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
        return (
          <div key={code}>
            {units.length > 1 ? (
              <>
                <p className="tiny">More than one unit reported ({units.join(", ")}). Not plotted together; table only.</p>
                {table}
              </>
            ) : groups[0].points.length < 2 ? (
              <>
                <p className="small">
                  <b>{groups[0].points[0]?.valueText} {groups[0].unit}</b>{" "}
                  <RangeBar value={groups[0].points[0]?.value ?? 0} low={groups[0].refLow} high={groups[0].refHigh} />
                </p>
                <p className="tiny">Your first confirmed result. The chart appears after your next one.</p>
              </>
            ) : (
              <>
                <TrendChart code={code} unit={units[0]} points={groups[0].points} refLow={groups[0].refLow} refHigh={groups[0].refHigh} />
                <details className="fold">
                  <summary>{code} values</summary>
                  {table}
                </details>
              </>
            )}
          </div>
        );
        });
        return panels.length > 1 ? <TrendTabs tabs={[...byCode.keys()]} panels={panels} /> : panels;
      })()}
    </section>
  );
}
