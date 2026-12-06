import type { Metadata } from "next";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { dbSizeBytes } from "@/lib/metrics";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Status · ThyroCare", robots: { index: false } };

/** Public liveness page: no patient counts, no PHI, no secrets. */
export default function Status() {
  let dbOk = true;
  try {
    db.prepare("SELECT 1").get();
  } catch {
    dbOk = false;
  }
  const size = dbSizeBytes();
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
    </div>
  );
}
