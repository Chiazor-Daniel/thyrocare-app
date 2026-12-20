import crypto from "node:crypto";
import path from "node:path";
import { z } from "zod";

const flag = z.enum(["0", "1"]);

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATA_DIR: z.string().min(1).optional(),
  TC_DB_PATH: z.string().min(1).optional(),
  TC_UPLOADS_DIR: z.string().min(1).optional(),
  SESSION_SECRET: z.string().min(32).optional(),
  UPLOAD_KEY: z.string().optional(),
  DEMO_MODE: flag.default("1"),
  DEMO_PASSWORD: z.string().min(8).default("thyrocare-demo"),
  DEMO_MFA_SECRET: z.string().optional(),
  MFA_ENFORCED: flag.default("0"),
  COOKIE_SECURE: flag.optional(),
  METRICS_TOKEN: z.string().min(8).optional(),
  SENSOR_INGEST_KEY: z.string().min(8).optional(),
  ALERT_WEBHOOK_URL: z.url().optional(),
  NOTIFY_WEBHOOK_URL: z.url().optional(),
  RESEND_API_KEY: z.string().min(8).optional(),
  RESEND_API_URL: z.url().default("https://api.resend.com/emails"),
  NOTIFY_FROM: z.string().optional(),
  CRON_SECRET: z.string().min(16).optional(),
  SCHEDULER_ENABLED: flag.default("0"),
  SCHEDULER_INTERVAL_MS: z.coerce.number().int().min(60_000).optional(),
  CLINICIAN_VERIFY_URL: z.url().optional(),
  CLINICIAN_VERIFY_TOKEN: z.string().optional(),
  RESET_WEBHOOK_URL: z.url().optional(),
  // RENDER_EXTERNAL_URL is set by Render, so a fresh deploy knows its own address.
  APP_BASE_URL: z.url().default(process.env.RENDER_EXTERNAL_URL ?? "http://localhost:3000"),
  // First system administrator on a clean install (DEMO_MODE=0). The one-time
  // setup link is written to the server log; see lib/db.ts ensureBootstrapAdmin.
  BOOTSTRAP_ADMIN_EMAIL: z.email().optional(),
  BOOTSTRAP_ADMIN_NAME: z.string().min(2).max(80).default("Administrator"),
  DEEPGRAM_API_KEY: z.string().min(16).optional(),
  OLLAMA_API_KEY: z.string().min(8).optional(),
  AI_ENABLED: flag.default("1"),
  OLLAMA_URL: z.url().default("http://127.0.0.1:11434"),
  AI_MODEL: z.string().min(1).default("deepseek-v4.1-flash:cloud"),
  LOG_LEVEL: z.enum(["trace", "debug", "info", "warn", "error", "fatal"]).default("info"),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(`Invalid environment: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
}
const raw = parsed.data;

const dataDir = raw.DATA_DIR ?? path.join(process.cwd(), "data");
const isProd = raw.NODE_ENV === "production";

// Local development and tests get deterministic development secrets. Production
// must supply SESSION_SECRET and UPLOAD_KEY (see assertProductionEnv).
const devSessionSecret = "thyrocare-development-session-secret-not-for-production";

function parseUploadKey(value: string): Buffer {
  const key = Buffer.from(value, "base64");
  if (key.length !== 32) throw new Error("UPLOAD_KEY must be 32 bytes, base64-encoded");
  return key;
}

export const env = {
  nodeEnv: raw.NODE_ENV,
  isProd,
  dataDir,
  dbPath: raw.TC_DB_PATH ?? path.join(dataDir, "thyrocare.db"),
  uploadsDir: raw.TC_UPLOADS_DIR ?? path.join(dataDir, "uploads"),
  sessionSecret: raw.SESSION_SECRET ?? devSessionSecret,
  uploadKey: raw.UPLOAD_KEY
    ? parseUploadKey(raw.UPLOAD_KEY)
    : crypto.createHash("sha256").update(`upload:${raw.SESSION_SECRET ?? devSessionSecret}`).digest(),
  demoMode: raw.DEMO_MODE === "1",
  demoPassword: raw.DEMO_PASSWORD,
  demoMfaSecret: raw.DEMO_MFA_SECRET,
  mfaEnforced: raw.MFA_ENFORCED === "1",
  // Secure cookies need HTTPS. Local production runs on plain HTTP, so default off
  // unless the operator sets COOKIE_SECURE=1.
  cookieSecure: raw.COOKIE_SECURE ? raw.COOKIE_SECURE === "1" : isProd && raw.APP_BASE_URL.startsWith("https://"),
  metricsToken: raw.METRICS_TOKEN,
  sensorIngestKey: raw.SENSOR_INGEST_KEY,
  alertWebhookUrl: raw.ALERT_WEBHOOK_URL,
  notifyWebhookUrl: raw.NOTIFY_WEBHOOK_URL,
  resendApiKey: raw.RESEND_API_KEY,
  resendApiUrl: raw.RESEND_API_URL,
  notifyFrom: raw.NOTIFY_FROM,
  cronSecret: raw.CRON_SECRET,
  schedulerEnabled: raw.SCHEDULER_ENABLED === "1",
  schedulerIntervalMs: raw.SCHEDULER_INTERVAL_MS,
  clinicianVerifyUrl: raw.CLINICIAN_VERIFY_URL,
  clinicianVerifyToken: raw.CLINICIAN_VERIFY_TOKEN,
  resetWebhookUrl: raw.RESET_WEBHOOK_URL,
  appBaseUrl: raw.APP_BASE_URL,
  bootstrapAdminEmail: raw.BOOTSTRAP_ADMIN_EMAIL?.toLowerCase(),
  bootstrapAdminName: raw.BOOTSTRAP_ADMIN_NAME,
  deepgramKey: raw.DEEPGRAM_API_KEY,
  ollamaKey: raw.OLLAMA_API_KEY,
  aiEnabled: raw.AI_ENABLED === "1",
  ollamaUrl: raw.OLLAMA_URL.replace(/\/$/, ""),
  aiModel: raw.AI_MODEL,
  logLevel: raw.LOG_LEVEL,
};

/** Fail fast at runtime, but not during `next build`, which has no runtime secrets. */
export function assertProductionEnv() {
  if (!env.isProd) return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const missing: string[] = [];
  if (!raw.SESSION_SECRET) missing.push("SESSION_SECRET");
  if (!raw.UPLOAD_KEY) missing.push("UPLOAD_KEY");
  if (missing.length) throw new Error(`Production requires ${missing.join(", ")}`);
  // Not fatal: the INCO reviewer build is a production server with demo mode on.
  // DEMO_MODE=0 is what removes the demo administrator credentials (lib/db.ts).
  if (env.demoMode) console.warn("[thyrocare] DEMO_MODE=1 in production: demo accounts sign in with the demo password");
}
