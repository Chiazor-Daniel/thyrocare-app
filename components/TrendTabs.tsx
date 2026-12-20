"use client";

import { useState } from "react";

/** One test at a time: pick TSH, FT4 or T3, see only that chart. Panels stay in the page for print and screen readers. */
export default function TrendTabs({ tabs, panels }: { tabs: string[]; panels: React.ReactNode[] }) {
  const [active, setActive] = useState(0);
  return (
    <>
      <div className="seg trend-tabs" role="tablist" aria-label="Choose a test">
        {tabs.map((t, i) => (
          <button key={t} type="button" role="tab" id={`trend-tab-${i}`} aria-selected={active === i} aria-controls={`trend-panel-${i}`} onClick={() => setActive(i)}>
            {t}
          </button>
        ))}
      </div>
      {panels.map((p, i) => (
        <div key={tabs[i]} role="tabpanel" id={`trend-panel-${i}`} aria-labelledby={`trend-tab-${i}`} hidden={active !== i}>
          {p}
        </div>
      ))}
    </>
  );
}
