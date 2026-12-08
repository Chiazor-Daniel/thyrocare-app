import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { env, assertProductionEnv } from "./env";
import { hashPassword } from "./password";
import { withBusyRetry } from "./resilience";

assertProductionEnv();
const root = process.cwd();
fs.mkdirSync(path.dirname(env.dbPath), { recursive: true });
export const uploadsDir = env.uploadsDir;
fs.mkdirSync(uploadsDir, { recursive: true });

const g = globalThis as typeof globalThis & { __tcDb?: DatabaseSync; __tcInit?: boolean };

/**
 * Opened on first query. `next build` imports route modules in parallel workers;
 * opening and migrating at import time made them race over the SQLite lock.
 */
function open(): DatabaseSync {
  const database = (g.__tcDb ??= new DatabaseSync(env.dbPath));
  if (!g.__tcInit) {
    g.__tcInit = true;
    init();
  }
  return database;
}

export const db = new Proxy({} as DatabaseSync, {
  get(_target, property) {
    const database = open();
    const value = Reflect.get(database, property, database);
    return typeof value === "function" ? value.bind(database) : value;
  },
});

function init() {
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('patient','clinician','clinic_admin','system_admin')),
  display_name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS clinics (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, timezone TEXT DEFAULT 'Africa/Lagos'
);
CREATE TABLE IF NOT EXISTS patient_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  condition TEXT CHECK (condition IN ('hypo','hyper')),
  condition_source TEXT, timezone TEXT DEFAULT 'Africa/Lagos',
  consent_at TEXT, setup_complete INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS clinician_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id), clinic TEXT, title TEXT,
  clinic_id INTEGER REFERENCES clinics(id), account_status TEXT DEFAULT 'active'
);
CREATE TABLE IF NOT EXISTS medications (
  id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES users(id),
  name TEXT NOT NULL, dose_value REAL, dose_unit TEXT, instructions TEXT,
  source TEXT, verification_status TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS medication_schedules (
  id INTEGER PRIMARY KEY, medication_id INTEGER NOT NULL REFERENCES medications(id),
  times_json TEXT NOT NULL, start_date TEXT, end_date TEXT, timezone TEXT,
  version INTEGER DEFAULT 1, created_by INTEGER, created_at TEXT
);
CREATE TABLE IF NOT EXISTS dose_events (
  id INTEGER PRIMARY KEY, schedule_id INTEGER NOT NULL REFERENCES medication_schedules(id),
  patient_id INTEGER NOT NULL REFERENCES users(id), scheduled_at TEXT NOT NULL,
  response_status TEXT NOT NULL DEFAULT 'unanswered'
    CHECK (response_status IN ('taken','missed','delayed','skipped','unanswered')),
  responded_at TEXT, reason TEXT, recorded_at TEXT
);
CREATE TABLE IF NOT EXISTS symptom_entries (
  id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES users(id),
  captured_at TEXT NOT NULL, local_date TEXT, source TEXT, note TEXT, status TEXT DEFAULT 'saved',
  red_flag_level TEXT, context_text TEXT
);
CREATE TABLE IF NOT EXISTS symptom_items (
  id INTEGER PRIMARY KEY, entry_id INTEGER NOT NULL REFERENCES symptom_entries(id),
  symptom_code TEXT, label TEXT, severity TEXT, onset_text TEXT, duration_text TEXT,
  trend TEXT, med_relationship TEXT
);
CREATE TABLE IF NOT EXISTS lab_reports (
  id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES users(id),
  laboratory_name TEXT, sample_date TEXT, uploaded_at TEXT,
  extraction_status TEXT DEFAULT 'confirmed', current_result_version INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS lab_files (
  id INTEGER PRIMARY KEY, report_id INTEGER NOT NULL REFERENCES lab_reports(id),
  version INTEGER NOT NULL, filename TEXT, mime TEXT, storage_path TEXT,
  sha256 TEXT, uploaded_at TEXT, is_original INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS lab_results (
  id INTEGER PRIMARY KEY, report_id INTEGER NOT NULL REFERENCES lab_reports(id),
  version INTEGER NOT NULL, test_code TEXT NOT NULL, value_text TEXT, value_num REAL,
  unit TEXT, ref_low REAL, ref_high REAL, ref_text TEXT, confirmed_at TEXT,
  is_current INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS share_grants (
  id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES users(id),
  clinician_id INTEGER NOT NULL REFERENCES users(id), scope_json TEXT,
  created_at TEXT, expires_at TEXT, revoked_at TEXT
);
CREATE TABLE IF NOT EXISTS clinician_notes (
  id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES users(id),
  clinician_id INTEGER NOT NULL REFERENCES users(id), grant_id INTEGER,
  note TEXT, review_state TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS audit_events (
  id INTEGER PRIMARY KEY, actor_id INTEGER, patient_id INTEGER,
  action TEXT NOT NULL, resource_type TEXT, resource_id INTEGER,
  meta_json TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS sensor_readings (
  id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES users(id),
  metric TEXT NOT NULL, value REAL NOT NULL, unit TEXT NOT NULL,
  recorded_at TEXT NOT NULL, source TEXT, created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_sensor_patient ON sensor_readings(patient_id, metric, recorded_at);
`);

/** Idempotent column migration for databases created before a column existed. */
function addColumn(table: string, column: string, type: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}
addColumn("symptom_entries", "red_flag_level", "TEXT");
addColumn("symptom_entries", "context_text", "TEXT");
addColumn("patient_profiles", "date_of_birth", "TEXT");
addColumn("patient_profiles", "language", "TEXT DEFAULT 'en'");
addColumn("patient_profiles", "clinic", "TEXT");
addColumn("patient_profiles", "contact_pref", "TEXT DEFAULT 'in_app'");
addColumn("users", "password_hash", "TEXT");
addColumn("users", "is_demo", "INTEGER DEFAULT 0");
addColumn("users", "mfa_secret", "TEXT");
addColumn("users", "mfa_enrolled_at", "TEXT");
addColumn("users", "session_version", "INTEGER DEFAULT 0");
addColumn("users", "reset_token_hash", "TEXT");
addColumn("users", "reset_expires_at", "TEXT");
addColumn("lab_files", "encrypted", "INTEGER DEFAULT 0");
addColumn("lab_files", "iv", "TEXT");
addColumn("audit_events", "request_id", "TEXT");
addColumn("clinician_profiles", "clinic_id", "INTEGER");
addColumn("clinician_profiles", "account_status", "TEXT DEFAULT 'active'");
allowAdminRoles();
seedIfEmpty();
ensureClinics();
backfillDemoAuth();
lockDisabledDemoAccounts();
}

/**
 * Older databases have a two-role CHECK on users. SQLite cannot alter a CHECK
 * in place, so copy the rows into a four-role table once.
 */
function allowAdminRoles() {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get() as { sql: string } | undefined;
  if (!row || row.sql.includes("clinic_admin")) return;
  db.exec("PRAGMA foreign_keys = OFF");
  try {
    db.exec(`
      BEGIN;
      CREATE TABLE users_v2 (
        id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('patient','clinician','clinic_admin','system_admin')),
        display_name TEXT NOT NULL,
        password_hash TEXT, is_demo INTEGER DEFAULT 0, mfa_secret TEXT, mfa_enrolled_at TEXT,
        session_version INTEGER DEFAULT 0, reset_token_hash TEXT, reset_expires_at TEXT
      );
      INSERT INTO users_v2 (id,email,role,display_name,password_hash,is_demo,mfa_secret,mfa_enrolled_at,session_version,reset_token_hash,reset_expires_at)
        SELECT id,email,role,display_name,password_hash,is_demo,mfa_secret,mfa_enrolled_at,session_version,reset_token_hash,reset_expires_at FROM users;
      DROP TABLE users;
      ALTER TABLE users_v2 RENAME TO users;
      COMMIT;
    `);
  } finally {
    db.exec("PRAGMA foreign_keys = ON");
  }
}

/** Existing databases predate clinics and the two admin demo accounts. */
function ensureClinics() {
  db.prepare("INSERT OR IGNORE INTO clinics (id, name, timezone) VALUES (1, 'Lagos Endocrine Clinic', 'Africa/Lagos')").run();
  db.prepare("UPDATE clinician_profiles SET clinic_id = 1 WHERE clinic_id IS NULL").run();
  db.prepare("UPDATE clinician_profiles SET account_status = 'active' WHERE account_status IS NULL").run();
  // Demo admins exist only in demo mode; with DEMO_MODE=0 a deployment must
  // bootstrap its own administrators rather than inherit a known password.
  if (env.demoMode) {
    const addUser = db.prepare(`INSERT INTO users (email, role, display_name)
      SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users WHERE email = ?)`);
    addUser.run("admin@demo.local", "clinic_admin", "Bisi Okonkwo", "admin@demo.local");
    addUser.run("ops@demo.local", "system_admin", "Tunde Balogun", "ops@demo.local");
    db.prepare(`INSERT OR IGNORE INTO clinician_profiles (user_id, clinic, title, clinic_id, account_status)
      SELECT id, 'Lagos Endocrine Clinic', 'Clinic administrator', 1, 'active' FROM users WHERE email = 'admin@demo.local'`).run();
  }
}

const iso = (d: Date) => d.toISOString();
const day = (offset: number, h: number, m = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  d.setHours(h, m, 0, 0);
  return d;
};

export function audit(actor: number | null, patient: number | null, action: string, type: string, id: number | null, meta?: object) {
  withBusyRetry(() =>
    db.prepare(`INSERT INTO audit_events (actor_id,patient_id,action,resource_type,resource_id,meta_json,created_at)
              VALUES (?,?,?,?,?,?,?)`).run(actor, patient, action, type, id, meta ? JSON.stringify(meta) : null, iso(new Date()))
  );
}

function seed() {
  const now = new Date();
  const users = [
    [1, "amara@demo.local", "patient", "Amara Eze"],
    [2, "grace@demo.local", "patient", "Grace Adeyemi"],
    [3, "adaeze@demo.local", "clinician", "Dr Adaeze Nwosu"],
    [4, "admin@demo.local", "clinic_admin", "Bisi Okonkwo"],
    [5, "ops@demo.local", "system_admin", "Tunde Balogun"],
  ];
  for (const u of users) db.prepare("INSERT INTO users (id,email,role,display_name) VALUES (?,?,?,?)").run(...u);

  db.prepare("INSERT INTO clinics (id,name,timezone) VALUES (1,'Lagos Endocrine Clinic','Africa/Lagos')").run();
  db.prepare(
    "INSERT INTO patient_profiles (user_id,condition,condition_source,timezone,consent_at,setup_complete) VALUES (1,'hypo','Entered by patient','Africa/Lagos',?,1)"
  ).run(iso(now));
  db.prepare(
    "INSERT INTO patient_profiles (user_id,condition,condition_source,timezone,consent_at,setup_complete) VALUES (2,'hyper','Entered by patient','Africa/Lagos',?,1)"
  ).run(iso(now));
  db.prepare(
    "INSERT INTO clinician_profiles (user_id, clinic, title, clinic_id, account_status) VALUES (3,'Lagos Endocrine Clinic','Consultant',1,'active')"
  ).run();
  db.prepare(
    "INSERT INTO clinician_profiles (user_id, clinic, title, clinic_id, account_status) VALUES (4,'Lagos Endocrine Clinic','Clinic administrator',1,'active')"
  ).run();

  const meds = [
    [1, 1, "Levothyroxine", 50, "mcg", "Take on an empty stomach", "Patient entry", "unverified", iso(now)],
    [2, 2, "Methimazole", 10, "mg", "Take with breakfast", "Patient entry", "unverified", iso(now)],
  ];
  for (const m of meds) db.prepare("INSERT INTO medications VALUES (?,?,?,?,?,?,?,?,?)").run(...m);

  db.prepare("INSERT INTO medication_schedules VALUES (1,1,'[\"07:00\"]','2026-11-01',NULL,'Africa/Lagos',1,1,?)").run(iso(now));
  db.prepare("INSERT INTO medication_schedules VALUES (2,2,'[\"08:00\"]','2026-11-01',NULL,'Africa/Lagos',1,2,?)").run(iso(now));

  const statuses = ["taken", "taken", "delayed", "taken", "skipped", "unanswered", "unanswered"];
  statuses.forEach((s, i) => {
    const at = day(i - 6, 7);
    db.prepare(`INSERT INTO dose_events (schedule_id,patient_id,scheduled_at,response_status,responded_at,recorded_at)
                VALUES (1,1,?,?,?,?)`).run(iso(at), s, s === "unanswered" ? null : iso(at), s === "unanswered" ? null : iso(at));
  });
  for (let i = 5; i >= 0; i--) {
    const at = day(-i, 8);
    db.prepare(`INSERT INTO dose_events (schedule_id,patient_id,scheduled_at,response_status,responded_at,recorded_at)
                VALUES (2,2,?,?,?,?)`).run(iso(at), "taken", iso(at), iso(at));
  }

  const entry = db.prepare(
    "INSERT INTO symptom_entries (id,patient_id,captured_at,local_date,source,note,status) VALUES (?,?,?,?,?,?,?)"
  );
  entry.run(1, 1, iso(new Date("2026-11-28T18:20:00+01:00")), "2026-11-28", "check-in", "Felt tired by late afternoon.", "saved");
  db.prepare("INSERT INTO symptom_items VALUES (1,1,'fatigue','Fatigue','Moderate',NULL,NULL,NULL,NULL)").run();
  entry.run(2, 1, iso(new Date("2026-12-02T09:05:00+01:00")), "2026-12-02", "check-in", "Cold hands in the morning.", "saved");
  db.prepare("INSERT INTO symptom_items VALUES (2,2,'cold_intolerance','Cold intolerance','Mild',NULL,NULL,NULL,NULL)").run();
  entry.run(3, 2, iso(new Date("2026-12-01T14:10:00+01:00")), "2026-12-01", "check-in", "Heart racing after lunch.", "saved");
  db.prepare("INSERT INTO symptom_items VALUES (3,3,'palpitations','Palpitations','Moderate',NULL,NULL,NULL,NULL)").run();

  // lab reports: older (Sep) + current (28 Nov)
  db.prepare("INSERT INTO lab_reports VALUES (1,1,'Lagos Diagnostics','2026-09-28',?,'confirmed',1)").run(iso(new Date("2026-09-29T10:00:00+01:00")));
  db.prepare("INSERT INTO lab_results (report_id,version,test_code,value_text,value_num,unit,ref_low,ref_high,ref_text,confirmed_at,is_current) VALUES (1,1,'TSH','3.8',3.8,'mIU/L',0.4,4.0,'0.4–4.0',?,1)").run(iso(new Date("2026-09-29T10:00:00+01:00")));
  db.prepare("INSERT INTO lab_results (report_id,version,test_code,value_text,value_num,unit,ref_low,ref_high,ref_text,confirmed_at,is_current) VALUES (1,1,'FT4','1.1',1.1,'ng/dL',0.8,1.8,'0.8–1.8',?,1)").run(iso(new Date("2026-09-29T10:00:00+01:00")));

  db.prepare("INSERT INTO lab_reports VALUES (2,1,'Lagos Diagnostics','2026-11-28',?,'confirmed',1)").run(iso(new Date("2026-11-29T09:30:00+01:00")));
  const res = [
    ["TSH", "3.2", 3.2, "mIU/L", 0.4, 4.0, "0.4–4.0"],
    ["FT4", "14.2", 14.2, "pmol/L", 9, 19, "9–19"],
    ["T3", "1.1", 1.1, "nmol/L", 0.9, 2.5, "0.9–2.5"],
  ];
  for (const r of res) {
    db.prepare(`INSERT INTO lab_results (report_id,version,test_code,value_text,value_num,unit,ref_low,ref_high,ref_text,confirmed_at,is_current)
                VALUES (2,1,?,?,?,?,?,?,?,?,1)`).run(...r, iso(new Date("2026-11-29T09:30:00+01:00")));
  }

  const fixture = path.join(root, "fixtures", "labs", "thyroid-panel-28-nov.png");
  if (fs.existsSync(fixture)) copyLabFile(2, 1, fixture, "thyroid-panel-28-nov.png");

  // Grace shared with Dr Adaeze
  const exp = new Date(now.getTime() + 7 * 864e5);
  db.prepare("INSERT INTO share_grants VALUES (1,2,3,?,?,?,NULL)").run(JSON.stringify({ scope: ["summary", "labs", "original_files"] }), iso(now), iso(exp));

  audit(1, 1, "lab.uploaded", "lab_report", 2, { version: 1 });
  audit(2, 2, "share.granted", "share_grant", 1, { clinician_id: 3 });
}

export function copyLabFile(reportId: number, version: number, sourcePath: string, filename: string) {
  const dest = path.join(uploadsDir, `${reportId}-v${version}-${filename.replace(/[^\w.-]/g, "_")}`);
  fs.copyFileSync(sourcePath, dest);
  const sha = crypto.createHash("sha256").update(fs.readFileSync(dest)).digest("hex");
  db.prepare(`INSERT INTO lab_files (report_id,version,filename,mime,storage_path,sha256,uploaded_at,is_original)
              VALUES (?,?,?,?,?,?,?,?)`).run(reportId, version, filename, "image/png", dest, sha, iso(new Date()), version === 1 ? 1 : 0);
  return dest;
}

/** DEMO_MODE=0 revokes credentials a demo boot created, including on already-seeded databases. */
function lockDisabledDemoAccounts() {
  if (env.demoMode) return;
  db.prepare(
    `UPDATE users SET password_hash = NULL, session_version = session_version + 1
     WHERE email LIKE '%@demo.local' AND password_hash IS NOT NULL`
  ).run();
}

function seedIfEmpty() {
  const seeded = db.prepare("SELECT count(*) c FROM users").get() as { c: number };
  if (seeded.c === 0) seed();
}

/**
 * Demo accounts get the configured demo password once; existing hashes are never overwritten.
 * With DEMO_MODE off no hash is written and `lockDisabledDemoAccounts` removes any that a
 * previous demo boot left behind.
 */
function backfillDemoAuth() {
  if (!env.demoMode) return;
  const rows = db
    .prepare("SELECT id, email, role, password_hash, mfa_secret FROM users WHERE email LIKE '%@demo.local'")
    .all() as { id: number; email: string; role: string; password_hash: string | null; mfa_secret: string | null }[];
  const setHash = db.prepare("UPDATE users SET password_hash = ?, is_demo = 1 WHERE id = ? AND password_hash IS NULL");
  const setSecret = db.prepare("UPDATE users SET mfa_secret = ? WHERE id = ? AND mfa_secret IS NULL AND role = 'clinician'");
  for (const u of rows) {
    setHash.run(hashPassword(env.demoPassword), u.id);
    db.prepare("UPDATE users SET is_demo = 1 WHERE id = ?").run(u.id);
    if (env.demoMfaSecret && u.mfa_secret === null) setSecret.run(env.demoMfaSecret, u.id);
  }
}
