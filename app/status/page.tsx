import type { Metadata } from "next";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { dbSizeBytes } from "@/lib/metrics";
import { productMetrics } from "@/lib/product-metrics";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Status · ThyroCare", robots: { index: false } };

/** Public liveness page: aggregate counts only — no PHI, no secrets. */
export default function Status() {
  let dbOk = true;
  try {
    db.prepare("SELECT 1").get();
  } catch {
    dbOk = false;
  }
  const size = dbSizeBytes();
  const product = dbOk ? productMetrics() : null;
  const pct = (v: number | null | undefined) => (typeof v === "number" ? `${(v * 100).toFixed(0)}%` : "n/a");
  const productRows: [string, string][] = product
    ? [
        ["Check-ins completed, 28 days", pct(product.checkinCompletionRate)],
        ["Symptom entries, 28 days", `${product.symptomEntries} · ${product.symptomEntriesPerPatient?.toFixed(1) ?? "n/a"} per patient`],
        ["Dose reminders answered", pct(product.medicationResponseRate)],
        ["Reminders with no answer", pct(product.unansweredReminderRate)],
        ["Lab records complete", pct(product.labRecordCompleteness)],
        ["Summaries shared", String(product.sharedSummaries)],
      ]
    : [];
  const rows: [string, string][] = [
    ["Service", "ThyroCare"],
    ["Version", "0.1.0"],
    ["Environment", env.nodeEnv],
    ["Uptime", `${Math.floor(process.uptime())} s`],
    ["Database", dbOk ? "reachable" : "unreachable"],
    ["Database size", size === null ? "unknown" : `${(size / 1024).toFixed(0)} KiB`],
    ["Checked", new Date().toISOString()],
  ];
  return (
    <div className="signin">
      <h1>Status</h1>
      <p className="sub">Live checks run on every request. This page carries no patient data.</p>
      <dl className="status-list">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd className={k === "Database" && !dbOk ? "bad" : undefined}>{v}</dd>
          </div>
        ))}
      </dl>
      {productRows.length > 0 && (
        <>
          <h2 style={{ fontSize: 16, margin: "18px 0 4px" }}>Product use</h2>
          <p className="sub" style={{ marginBottom: 8 }}>
            Usage signals from the demo data. They are not clinical outcomes.
          </p>
          <dl className="status-list">
            {productRows.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </div>
  );
}
