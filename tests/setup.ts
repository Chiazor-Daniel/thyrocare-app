import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// Must be set before any app module imports lib/db, which opens the database at import time.
const dir = mkdtempSync(path.join(os.tmpdir(), "thyrocare-test-"));
process.env.TC_DB_PATH = path.join(dir, "test.db");
process.env.TC_UPLOADS_DIR = path.join(dir, "uploads");
process.env.DEMO_MODE = "1";
process.env.MFA_ENFORCED = "0";
process.env.SESSION_SECRET = "test-session-secret-at-least-32-characters-long";
process.env.UPLOAD_KEY = Buffer.alloc(32, 7).toString("base64");
process.env.SENSOR_INGEST_KEY = "test-sensor-ingest-key";

process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
