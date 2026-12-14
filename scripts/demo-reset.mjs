#!/usr/bin/env node
/**
 * Throw the demo database away so the next boot seeds a fresh one.
 *
 * The demo dataset carries dates (a seven-day grant, a visit three days out,
 * message timestamps). Left alone it ages, and a week-old database opens on
 * "access ended" — the loop looks broken when it is only stale. This moves the
 * current file aside instead of deleting it, so nothing is lost.
 *
 *   npm run demo:reset          # stop the dev server first
 *   npm run demo:reset -- --yes # skip the confirmation when a server is up
 */
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

const root = process.cwd();
const envFile = path.join(root, ".env.local");
const env = {};
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const demoMode = (process.env.DEMO_MODE ?? env.DEMO_MODE ?? "1") !== "0";
if (!demoMode) {
  console.error("DEMO_MODE is off for this project. Refusing to reset a non-demo database.");
  process.exit(1);
}

const dataDir = process.env.DATA_DIR || env.DATA_DIR || path.join(root, "data");
const dbPath = process.env.TC_DB_PATH || env.TC_DB_PATH || path.join(dataDir, "thyrocare.db");

const portBusy = await new Promise((resolve) => {
  const socket = net.connect({ port: 3000, host: "127.0.0.1" });
  socket.setTimeout(400);
  socket.on("connect", () => { socket.destroy(); resolve(true); });
  socket.on("timeout", () => { socket.destroy(); resolve(false); });
  socket.on("error", () => resolve(false));
});
const forced = process.argv.includes("--yes") || process.argv.includes("--force");
if (portBusy && !forced) {
  console.error("A server is listening on :3000 and holds the database open.");
  console.error("Stop it first (Ctrl+C in that terminal), then run this again.");
  console.error("Re-run with --yes to reset anyway; the running server keeps its old handle.");
  process.exit(1);
}

if (!fs.existsSync(dbPath)) {
  console.log(`Nothing to reset: ${dbPath} does not exist. Start the app and it will seed.`);
  process.exit(0);
}

// Real accounts (sign-ups, invited staff) share this file. Never throw those away
// because someone asked for a clean demo.
const { DatabaseSync } = await import("node:sqlite");
try {
  const probe = new DatabaseSync(dbPath, { readOnly: true });
  const real = probe.prepare("SELECT count(*) AS c FROM users WHERE is_demo = 0").get();
  probe.close();
  if (real.c > 0 && !forced) {
    console.error(`This database holds ${real.c} real account(s), not only demo data.`);
    console.error("Resetting deletes them. Export anything you need, then re-run with --yes.");
    process.exit(1);
  }
} catch {
  // No readable schema yet (empty or brand-new file): nothing worth protecting.
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const backupDir = path.join(dataDir, "backups", stamp);
fs.mkdirSync(backupDir, { recursive: true });
for (const suffix of ["", "-wal", "-shm"]) {
  const from = dbPath + suffix;
  if (!fs.existsSync(from)) continue;
  const to = path.join(backupDir, path.basename(dbPath) + suffix);
  fs.renameSync(from, to);
}

console.log(`Moved the old database to ${path.relative(root, backupDir)}`);
console.log("Start the app (npm run dev). It seeds a fresh demo with today's dates:");
console.log("  patients   amara@demo.local, grace@demo.local");
console.log("  clinician  adaeze@demo.local");
console.log("  admins     admin@demo.local, ops@demo.local");
console.log(`  password   ${process.env.DEMO_PASSWORD ?? env.DEMO_PASSWORD ?? "thyrocare-demo"}`);
