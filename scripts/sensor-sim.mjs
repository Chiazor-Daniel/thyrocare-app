// Demo wearable gateway: posts one resting heart rate every few seconds so the
// Vitals tab can be shown live. Run:
//   node --env-file=.env.local scripts/sensor-sim.mjs
// Env: APP_BASE_URL, SENSOR_INGEST_KEY, SENSOR_PATIENT_ID (default 1),
//      SENSOR_INTERVAL_MS (default 5000).

const base = (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const key = process.env.SENSOR_INGEST_KEY;
const patientId = Number(process.env.SENSOR_PATIENT_ID ?? 1);
const interval = Number(process.env.SENSOR_INTERVAL_MS ?? 5000);

if (!key) {
  console.error("SENSOR_INGEST_KEY is not set. Add it to .env.local or export it.");
  process.exit(1);
}

let stopped = false;
process.on("SIGINT", () => {
  stopped = true;
  console.log("\nStopped.");
  process.exit(0);
});

async function tick() {
  // 62–84 bpm with a slow drift, which looks like a resting trace rather than noise.
  const value = Math.round(73 + Math.sin(Date.now() / 60_000) * 6 + (Math.random() * 4 - 2));
  const res = await fetch(`${base}/api/sensor/readings`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({
      patientId,
      value,
      unit: "bpm",
      recordedAt: new Date().toISOString(),
      source: "demo wearable",
    }),
  });
  const body = await res.text();
  console.log(res.status, value, "bpm", res.ok ? "" : body);
}

while (!stopped) {
  await tick().catch((err) => console.error("send failed:", err.message));
  await new Promise((resolve) => setTimeout(resolve, interval));
}
