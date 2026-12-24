import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { env, assertProductionEnv } from "./env";
import { hashPassword } from "./password";
import { withBusyRetry } from "./resilience";
import { doseInstantOn } from "./schedule";
import { symptomLabel } from "./symptoms";

assertProductionEnv();
const root = process.cwd();
fs.mkdirSync(path.dirname(env.dbPath), { recursive: true, mode: 0o700 });
export const uploadsDir = env.uploadsDir;
fs.mkdirSync(uploadsDir, { recursive: true, mode: 0o700 });

const g = globalThis as typeof globalThis & { __tcDb?: DatabaseSync; __tcInit?: boolean };

/**
 * Opened on first query. `next build` imports route modules in parallel workers;
 * opening and migrating at import time made them race over the SQLite lock.
 */
function open(): DatabaseSync {
  const database = (g.__tcDb ??= new DatabaseSync(env.dbPath));
  // The record is health data: keep the database file private to the app's own user.
  try {
    fs.chmodSync(env.dbPath, 0o600);
  } catch {
    // A read-only or foreign mount cannot be changed; the operator owns that permission.
  }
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
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, timezone TEXT DEFAULT 'Europe/Berlin'
);
CREATE TABLE IF NOT EXISTS patient_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  condition TEXT CHECK (condition IN ('hypo','hyper')),
  condition_source TEXT, timezone TEXT DEFAULT 'Europe/Berlin',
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
CREATE TABLE IF NOT EXISTS access_requests (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, organisation TEXT NOT NULL,
  role_title TEXT, message TEXT, created_at TEXT NOT NULL, handled_at TEXT, handled_by INTEGER REFERENCES users(id)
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

-- Care loop: invitations, notifications, messages, views and visits.
CREATE TABLE IF NOT EXISTS share_invites (
  id INTEGER PRIMARY KEY,
  code_hash TEXT UNIQUE NOT NULL,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_by_role TEXT NOT NULL CHECK (created_by_role IN ('patient','clinician')),
  patient_id INTEGER REFERENCES users(id),
  clinician_id INTEGER REFERENCES users(id),
  scope_json TEXT NOT NULL,
  days INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  consumed_by INTEGER
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link TEXT,
  dedupe_key TEXT,
  created_at TEXT NOT NULL,
  read_at TEXT,
  delivered_at TEXT,
  delivery_status TEXT NOT NULL DEFAULT 'pending',
  delivery_error TEXT
);
CREATE TABLE IF NOT EXISTS patient_messages (
  id INTEGER PRIMARY KEY,
  patient_id INTEGER NOT NULL REFERENCES users(id),
  clinician_id INTEGER NOT NULL REFERENCES users(id),
  grant_id INTEGER REFERENCES share_grants(id),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  read_at TEXT
);
CREATE TABLE IF NOT EXISTS grant_views (
  id INTEGER PRIMARY KEY,
  grant_id INTEGER NOT NULL REFERENCES share_grants(id),
  clinician_id INTEGER NOT NULL REFERENCES users(id),
  patient_id INTEGER NOT NULL REFERENCES users(id),
  viewed_day TEXT NOT NULL,
  viewed_at TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 1,
  UNIQUE (grant_id, viewed_day)
);
CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY,
  patient_id INTEGER NOT NULL REFERENCES users(id),
  clinician_id INTEGER REFERENCES users(id),
  scheduled_for TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','completed','cancelled')),
  patient_note TEXT,
  post_visit_note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at);
DROP INDEX IF EXISTS idx_notifications_dedupe;
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe ON notifications(user_id, dedupe_key);
CREATE UNIQUE INDEX IF NOT EXISTS idx_share_invites_code ON share_invites(code_hash);
CREATE INDEX IF NOT EXISTS idx_share_invites_open ON share_invites(consumed_at, expires_at);
CREATE INDEX IF NOT EXISTS idx_patient_messages_patient ON patient_messages(patient_id, created_at);
CREATE INDEX IF NOT EXISTS idx_grant_views_patient ON grant_views(patient_id, viewed_day);
CREATE INDEX IF NOT EXISTS idx_appointments_patient ON appointments(patient_id, scheduled_for);
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate_limits_reset ON rate_limits(reset_at);
CREATE TABLE IF NOT EXISTS live_events (
  id INTEGER PRIMARY KEY,
  patient_id INTEGER NOT NULL REFERENCES users(id),
  type TEXT NOT NULL,
  at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_live_events_patient ON live_events(patient_id, id);
`);

/** Idempotent column migration for databases created before a column existed. */
function addColumn(table: string, column: string, type: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}
addColumn("dose_events", "snoozed_until", "TEXT");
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
addColumn("clinician_profiles", "verification_status", "TEXT DEFAULT 'unverified'");
addColumn("clinician_profiles", "license_id", "TEXT");
addColumn("clinician_profiles", "verified_at", "TEXT");
addColumn("share_grants", "end_reason", "TEXT");
addColumn("share_grants", "renewed_at", "TEXT");
addColumn("share_grants", "role", "TEXT DEFAULT 'clinician'");
addColumn("patient_messages", "sender_role", "TEXT DEFAULT 'clinician'");
addColumn("clinician_profiles", "verification_source", "TEXT");
addColumn("clinician_profiles", "verification_reference", "TEXT");
allowAdminRoles();
addColumn("users", "mfa_last_step", "INTEGER");
renameDemoIdentity();
seedIfEmpty();
ensureBootstrapAdmin();
ensureClinics();
backfillDemoAuth();
backfillCare();
backfillDemoLabs();
fixDemoFt4Unit();
backfillDemoTrend();
backfillDemoVitals();
repairDemoRows();
backfillDemoHistory();
backfillDemoCare();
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

/**
 * Demo people and places were first Lagos-based; they are now English names in Berlin. A database
 * created earlier keeps its rows, so rename them in place (ids, passwords and history are untouched).
 * Safe to run on every boot: once renamed there is nothing left to match.
 */
function renameDemoIdentity() {
  if (!env.demoMode) return;
  const users: [string, string, string][] = [
    ["amara@demo.local", "emma@demo.local", "Emma Clarke"],
    ["grace@demo.local", "grace@demo.local", "Grace Hartley"],
    ["adaeze@demo.local", "james@demo.local", "Dr James Whitmore"],
    ["admin@demo.local", "admin@demo.local", "Sarah Bennett"],
    ["ops@demo.local", "ops@demo.local", "Thomas Reid"],
  ];
  for (const [from, to, name] of users) {
    const exists = db.prepare("SELECT 1 FROM users WHERE email = ?").get(to);
    if (from !== to && exists) continue;
    db.prepare("UPDATE users SET email = ?, display_name = ? WHERE email = ?").run(to, name, from);
  }
  db.prepare("UPDATE clinics SET name = 'Berlin Endocrine Clinic', timezone = 'Europe/Berlin' WHERE name = 'Lagos Endocrine Clinic'").run();
  db.prepare("UPDATE clinician_profiles SET clinic = 'Berlin Endocrine Clinic' WHERE clinic = 'Lagos Endocrine Clinic'").run();
  db.prepare("UPDATE clinician_profiles SET license_id = 'LAEK-0000' WHERE license_id = 'MDCN-0000'").run();
  db.prepare("UPDATE lab_reports SET laboratory_name = 'Mitte Diagnostics Berlin' WHERE laboratory_name = 'Lagos Diagnostics'").run();
  // Lagos and Berlin share UTC+1 in winter, so stored dose instants stay correct; later ones follow Berlin's clock.
  db.prepare(
    `UPDATE patient_profiles SET timezone = 'Europe/Berlin'
     WHERE timezone = 'Africa/Lagos' AND user_id IN (SELECT id FROM users WHERE email LIKE '%@demo.local')`
  ).run();
  db.prepare(
    `UPDATE medication_schedules SET timezone = 'Europe/Berlin'
     WHERE timezone = 'Africa/Lagos'
       AND medication_id IN (SELECT m.id FROM medications m JOIN users u ON u.id = m.patient_id WHERE u.email LIKE '%@demo.local')`
  ).run();
}

/** Existing databases predate clinics and the two admin demo accounts. */
function ensureClinics() {
  db.prepare("UPDATE clinician_profiles SET account_status = 'active' WHERE account_status IS NULL").run();
  // The demo clinic exists only in demo mode; a real install adds its own clinics.
  if (!env.demoMode) return;
  db.prepare("INSERT OR IGNORE INTO clinics (id, name, timezone) VALUES (1, 'Berlin Endocrine Clinic', 'Europe/Berlin')").run();
  db.prepare("UPDATE clinician_profiles SET clinic_id = 1 WHERE clinic_id IS NULL").run();
  // Demo admins exist only in demo mode; with DEMO_MODE=0 a deployment must
  // bootstrap its own administrators rather than inherit a known password.
  if (env.demoMode) {
    const addUser = db.prepare(`INSERT INTO users (email, role, display_name)
      SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users WHERE email = ?)`);
    addUser.run("admin@demo.local", "clinic_admin", "Sarah Bennett", "admin@demo.local");
    addUser.run("ops@demo.local", "system_admin", "Thomas Reid", "ops@demo.local");
    db.prepare(`INSERT OR IGNORE INTO clinician_profiles (user_id, clinic, title, clinic_id, account_status)
      SELECT id, 'Berlin Endocrine Clinic', 'Clinic administrator', 1, 'active' FROM users WHERE email = 'admin@demo.local'`).run();
  }
}

const iso = (d: Date) => d.toISOString();
const DEMO_NOTE =
  "Your TSH is 0.18: still below range, but rising since June. Keep taking methimazole as prescribed and book a blood draw the week before we meet.";

/** A demo instant on Berlin's clock, not the server's: on a UTC host a 07:00 dose must still be 07:00. */
const day = (offset: number, h: number, m = 0) => {
  const local = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date(Date.now() + offset * 864e5));
  return doseInstantOn(local, `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`, "Europe/Berlin")!;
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
    [1, "emma@demo.local", "patient", "Emma Clarke"],
    [2, "grace@demo.local", "patient", "Grace Hartley"],
    [3, "james@demo.local", "clinician", "Dr James Whitmore"],
    [4, "admin@demo.local", "clinic_admin", "Sarah Bennett"],
    [5, "ops@demo.local", "system_admin", "Thomas Reid"],
  ];
  for (const u of users) db.prepare("INSERT INTO users (id,email,role,display_name) VALUES (?,?,?,?)").run(...u);

  db.prepare("INSERT INTO clinics (id,name,timezone) VALUES (1,'Berlin Endocrine Clinic','Europe/Berlin')").run();
  db.prepare(
    "INSERT INTO patient_profiles (user_id,condition,condition_source,timezone,consent_at,setup_complete) VALUES (1,'hypo','Entered by patient','Europe/Berlin',?,1)"
  ).run(iso(now));
  db.prepare(
    "INSERT INTO patient_profiles (user_id,condition,condition_source,timezone,consent_at,setup_complete) VALUES (2,'hyper','Entered by patient','Europe/Berlin',?,1)"
  ).run(iso(now));
  db.prepare(
    "INSERT INTO clinician_profiles (user_id, clinic, title, clinic_id, account_status) VALUES (3,'Berlin Endocrine Clinic','Consultant',1,'active')"
  ).run();
  db.prepare(
    "INSERT INTO clinician_profiles (user_id, clinic, title, clinic_id, account_status) VALUES (4,'Berlin Endocrine Clinic','Clinic administrator',1,'active')"
  ).run();
  db.prepare(
    "UPDATE clinician_profiles SET verification_status='verified', license_id='LAEK-0000', verified_at=? WHERE user_id=3"
  ).run(iso(now));

  const meds = [
    [1, 1, "Levothyroxine", 50, "mcg", "Take on an empty stomach", "Patient entry", "unverified", iso(now)],
    [2, 2, "Methimazole", 10, "mg", "Take with breakfast", "Patient entry", "unverified", iso(now)],
  ];
  for (const m of meds) db.prepare("INSERT INTO medications VALUES (?,?,?,?,?,?,?,?,?)").run(...m);

  db.prepare("INSERT INTO medication_schedules VALUES (1,1,'[\"07:00\"]','2026-11-01',NULL,'Europe/Berlin',1,1,?)").run(iso(now));
  db.prepare("INSERT INTO medication_schedules VALUES (2,2,'[\"08:00\"]','2026-11-01',NULL,'Europe/Berlin',1,2,?)").run(iso(now));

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
  db.prepare("INSERT INTO symptom_items VALUES (2,2,'cold_intolerance','Feeling cold','Mild',NULL,NULL,NULL,NULL)").run();
  entry.run(3, 2, iso(new Date("2026-12-01T14:10:00+01:00")), "2026-12-01", "check-in", "Heart racing after lunch.", "saved");
  db.prepare("INSERT INTO symptom_items VALUES (3,3,'palpitations','Racing heartbeat','Moderate',NULL,NULL,NULL,NULL)").run();

  // lab reports: older (Sep) + current (28 Nov)
  db.prepare("INSERT INTO lab_reports VALUES (1,1,'Mitte Diagnostics Berlin','2026-09-28',?,'confirmed',1)").run(iso(new Date("2026-09-29T10:00:00+01:00")));
  db.prepare("INSERT INTO lab_results (report_id,version,test_code,value_text,value_num,unit,ref_low,ref_high,ref_text,confirmed_at,is_current) VALUES (1,1,'TSH','3.8',3.8,'mIU/L',0.4,4.0,'0.4–4.0',?,1)").run(iso(new Date("2026-09-29T10:00:00+01:00")));
  db.prepare("INSERT INTO lab_results (report_id,version,test_code,value_text,value_num,unit,ref_low,ref_high,ref_text,confirmed_at,is_current) VALUES (1,1,'FT4','13.5',13.5,'pmol/L',9,19,'9–19',?,1)").run(iso(new Date("2026-09-29T10:00:00+01:00")));

  db.prepare("INSERT INTO lab_reports VALUES (2,1,'Mitte Diagnostics Berlin','2026-11-28',?,'confirmed',1)").run(iso(new Date("2026-11-29T09:30:00+01:00")));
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

  // Grace shared with Dr James
  const exp = new Date(now.getTime() + 7 * 864e5);
  const grant = db.prepare(
    `INSERT INTO share_grants (patient_id,clinician_id,scope_json,created_at,expires_at,revoked_at)
     VALUES (2,3,?,?,?,NULL)`
  ).run(JSON.stringify({ scope: ["summary", "labs", "original_files"] }), iso(now), iso(exp));
  const grantId = Number(grant.lastInsertRowid);

  // A thread with both receipt states, so the demo opens on a conversation and
  // not an empty card: one read clinician note, the patient's reply (read), and
  // one unread note that lights the badge on the patient's home.
  const note = db.prepare(
    "INSERT INTO patient_messages (patient_id,clinician_id,grant_id,body,created_at,read_at,sender_role) VALUES (2,3,?,?,?,?,'clinician')"
  );
  note.run(grantId, DEMO_NOTE, iso(day(-2, 10)), iso(day(-2, 12)));
  db.prepare(
    "INSERT INTO patient_messages (patient_id,clinician_id,grant_id,body,created_at,read_at,sender_role) VALUES (2,3,?,?,?,?,'patient')"
  ).run(grantId, "Booked for Thursday morning. I will bring the September report too.", iso(day(-1, 8)), iso(day(-1, 9)));
  note.run(grantId, "One more thing for the visit: note any morning palpitations in your check-in that week.", iso(day(0, 8)), null);

  // A booked visit gives the printable summary a date to carry.
  db.prepare(
    `INSERT INTO appointments (patient_id, clinician_id, scheduled_for, status, patient_note, created_at)
     VALUES (2,3,?,'scheduled',?,?)`
  ).run(iso(day(3, 9)), "Ask about the morning fatigue and whether the dose still fits.", iso(now));

  audit(1, 1, "lab.uploaded", "lab_report", 2, { version: 1 });
  audit(2, 2, "share.granted", "share_grant", grantId, { clinician_id: 3 });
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

/**
 * Existing databases predate clinician verification. Nothing is verified by
 * default; the demo clinician is the only identity a demo boot trusts, so the
 * one-click cards keep working.
 */
function backfillCare() {
  db.prepare("UPDATE clinician_profiles SET verification_status = 'unverified' WHERE verification_status IS NULL").run();
  if (!env.demoMode) return;
  db.prepare(
    `UPDATE clinician_profiles SET verification_status='verified', license_id=COALESCE(license_id,'LAEK-0000'),
       verified_at=COALESCE(verified_at, ?)
     WHERE user_id IN (SELECT id FROM users WHERE email='james@demo.local')`
  ).run(iso(new Date()));
}

/**
 * The demo grant on the share screen covers labs, so a demo patient with no
 * lab report makes the clinician's first screen look broken. Give the patient
 * who actually shares in the demo (grace@demo.local) one confirmed panel if
 * they have none. Demo mode only, idempotent, and it never touches a real
 * account.
 */
function backfillDemoLabs() {
  if (!env.demoMode) return;
  const grace = db
    .prepare("SELECT id FROM users WHERE email = 'grace@demo.local' AND role = 'patient'")
    .get() as { id: number } | undefined;
  if (!grace) return;
  const existing = db.prepare("SELECT count(*) AS c FROM lab_reports WHERE patient_id = ?").get(grace.id) as { c: number };
  if (existing.c > 0) return;

  const sample = day(-6, 9);
  const sampleDate = iso(sample).slice(0, 10);
  const at = iso(day(-5, 10));
  tx(() => {
    const r = db
      .prepare(
        `INSERT INTO lab_reports (patient_id, laboratory_name, sample_date, uploaded_at, extraction_status, current_result_version)
         VALUES (?,?,?,?,'confirmed',1)`
      )
      .run(grace.id, "Mitte Diagnostics Berlin", sampleDate, at);
    const reportId = Number(r.lastInsertRowid);
    const rows: [string, string, number, string, number, number, string][] = [
      ["TSH", "0.18", 0.18, "mIU/L", 0.4, 4.0, "0.4–4.0"],
      ["FT4", "20.4", 20.4, "pmol/L", 9, 19, "9–19"],
      ["T3", "1.6", 1.6, "nmol/L", 0.9, 2.5, "0.9–2.5"],
    ];
    const ins = db.prepare(
      `INSERT INTO lab_results (report_id, version, test_code, value_text, value_num, unit, ref_low, ref_high, ref_text, confirmed_at, is_current)
       VALUES (?,1,?,?,?,?,?,?,?,?,1)`
    );
    for (const row of rows) ins.run(reportId, ...row, at);
  });
}

/**
 * A trend needs history. The demo patients have one or two lab reports, so every lab screen is a
 * plain table. Give each demo patient three earlier, confirmed panels that tell a believable
 * story for their condition, scaled from their latest values so units always match. Demo mode
 * only, once per patient (it stops when a patient already has three or more reports).
 */
function backfillDemoTrend() {
  if (!env.demoMode) return;
  const factors = {
    hypo: { TSH: [3.4, 2.6, 1.7], FT4: [0.55, 0.7, 0.85], T3: [0.6, 0.75, 0.9] },
    hyper: { TSH: [0.12, 0.3, 0.55], FT4: [1.6, 1.4, 1.2], T3: [2.4, 2.0, 1.5] },
  } as const;
  const people = db
    .prepare(
      `SELECT u.id, COALESCE(pp.condition, 'hypo') AS condition FROM users u
       LEFT JOIN patient_profiles pp ON pp.user_id = u.id WHERE u.email IN ('emma@demo.local','grace@demo.local')`
    )
    .all() as { id: number; condition: string }[];
  for (const p of people) {
    const count = (db.prepare("SELECT count(*) AS c FROM lab_reports WHERE patient_id = ?").get(p.id) as { c: number }).c;
    if (count === 0 || count >= 3) continue;
    const latest = db
      .prepare("SELECT id, sample_date FROM lab_reports WHERE patient_id = ? ORDER BY sample_date DESC, id DESC LIMIT 1")
      .get(p.id) as { id: number; sample_date: string };
    const rows = db
      .prepare("SELECT test_code, value_num, unit, ref_low, ref_high, ref_text FROM lab_results WHERE report_id = ? AND is_current = 1 AND value_num IS NOT NULL")
      .all(latest.id) as { test_code: string; value_num: number; unit: string; ref_low: number | null; ref_high: number | null; ref_text: string | null }[];
    const set = factors[p.condition === "hyper" ? "hyper" : "hypo"];
    tx(() => {
      [196, 140, 84].forEach((back, k) => {
        const drawn = Date.parse(latest.sample_date + "T09:00:00Z") - back * 864e5;
        const date = new Date(drawn).toISOString().slice(0, 10);
        const at = iso(new Date(drawn + 864e5));
        const report = db
          .prepare(
            `INSERT INTO lab_reports (patient_id, laboratory_name, sample_date, uploaded_at, extraction_status, current_result_version)
             VALUES (?,?,?,?,'confirmed',1)`
          )
          .run(p.id, "Mitte Diagnostics Berlin", date, at);
        for (const r of rows) {
          const f = (set as Record<string, readonly number[]>)[r.test_code]?.[k];
          if (!f) continue;
          const v = Number((r.value_num * f).toFixed(r.value_num * f < 1 ? 2 : 1));
          db.prepare(
            `INSERT INTO lab_results (report_id, version, test_code, value_text, value_num, unit, ref_low, ref_high, ref_text, confirmed_at, is_current)
             VALUES (?,1,?,?,?,?,?,?,?,?,1)`
          ).run(Number(report.lastInsertRowid), r.test_code, String(v), v, r.unit, r.ref_low, r.ref_high, r.ref_text, at);
        }
      });
    });
  }
}

/**
 * Early demo databases stored the demo patient's September FT4 in ng/dL beside a November result in
 * pmol/L, so the two could never be charted together. Restate it in pmol/L (about 1.1 ng/dL x 12.9).
 * Demo account only, and only that exact seeded row.
 */
function fixDemoFt4Unit() {
  if (!env.demoMode) return;
  db.prepare(
    `UPDATE lab_results SET value_text = '13.5', value_num = 13.5, unit = 'pmol/L', ref_low = 9, ref_high = 19, ref_text = '9–19'
     WHERE test_code = 'FT4' AND unit = 'ng/dL' AND value_text = '1.1'
       AND report_id IN (SELECT lr.id FROM lab_reports lr JOIN users u ON u.id = lr.patient_id WHERE u.email = 'emma@demo.local')`
  ).run();
}

/** Demo rows written by earlier versions that contradict the record they sit in. Exact seeded rows only. */
function repairDemoRows() {
  if (!env.demoMode) return;
  const demo = "(SELECT id FROM users WHERE email IN ('emma@demo.local','grace@demo.local'))";
  db.prepare(`UPDATE patient_messages SET body = ? WHERE body LIKE 'Your latest TSH is in range. Keep the same dose%' AND patient_id IN ${demo}`).run(DEMO_NOTE);
  // Backfilled panels were stamped with the boot time instead of the day after the sample.
  db.prepare(
    `UPDATE lab_reports SET uploaded_at = date(sample_date, '+1 day') || 'T09:00:00.000Z'
     WHERE patient_id IN ${demo} AND laboratory_name = 'Mitte Diagnostics Berlin'
       AND julianday(uploaded_at) - julianday(sample_date) > 4
       AND id NOT IN (SELECT report_id FROM lab_files)`
  ).run();
  // A UTC host seeded doses an hour off the schedule, so one day could hold two. Keep the answered or scheduled one.
  db.prepare(
    `DELETE FROM dose_events WHERE response_status = 'unanswered' AND patient_id IN ${demo}
       AND EXISTS (SELECT 1 FROM dose_events o WHERE o.schedule_id = dose_events.schedule_id AND o.id <> dose_events.id
                   AND date(o.scheduled_at) = date(dose_events.scheduled_at)
                   AND (o.response_status <> 'unanswered' OR o.id > dose_events.id))`
  ).run();
}

/**
 * The health timeline needs a past. Give each demo patient check-ins that ease as their labs improve,
 * and dose answers back to the start of the current schedule. Demo mode only, and once: it stops as
 * soon as a patient has any check-in older than two months.
 */
function backfillDemoHistory() {
  if (!env.demoMode) return;
  const story: Record<string, [daysAgo: number, note: string | null, items: [code: string, severity: string][]][]> = {
    "emma@demo.local": [
      [214, "Need a nap most afternoons.", [["fatigue", "Severe"], ["cold_intolerance", "Moderate"], ["dry_skin", "Moderate"]]],
      [196, null, [["fatigue", "Severe"], ["weight_gain", "Moderate"]]],
      [181, "Words slip away in meetings.", [["slow_thinking", "Moderate"], ["fatigue", "Severe"]]],
      [163, null, [["fatigue", "Moderate"], ["cold_intolerance", "Moderate"], ["constipation", "Mild"]]],
      [149, "Hair in the shower drain again.", [["hair_loss", "Moderate"], ["fatigue", "Moderate"]]],
      [131, null, [["fatigue", "Moderate"], ["muscle_aches", "Mild"]]],
      [112, "Slept through the night for the first time in weeks.", [["fatigue", "Mild"], ["dry_skin", "Mild"]]],
      [96, null, [["cold_intolerance", "Mild"], ["fatigue", "Moderate"]]],
      [79, null, [["fatigue", "Mild"]]],
      [64, "Good week. Walked to work.", []],
      [46, null, [["fatigue", "Mild"], ["cold_intolerance", "Mild"]]],
    ],
    "grace@demo.local": [
      [198, "Heart pounding on the stairs.", [["palpitations", "Severe"], ["tremor", "Moderate"], ["heat_intolerance", "Moderate"]]],
      [176, null, [["insomnia", "Severe"], ["anxiety", "Moderate"], ["palpitations", "Severe"]]],
      [155, "Lost another two kilos without trying.", [["weight_loss", "Moderate"], ["palpitations", "Moderate"]]],
      [133, null, [["tremor", "Mild"], ["insomnia", "Moderate"]]],
      [109, null, [["palpitations", "Moderate"], ["heat_intolerance", "Mild"]]],
      [84, "Sleeping better.", [["insomnia", "Mild"]]],
      [58, null, [["palpitations", "Mild"], ["irritability", "Mild"]]],
      [37, null, [["palpitations", "Mild"]]],
    ],
  };
  const answers = ["taken", "taken", "taken", "delayed", "taken", "taken", "taken", "taken", "unanswered", "taken", "taken", "skipped", "taken"];
  for (const [email, entries] of Object.entries(story)) {
    const u = db.prepare("SELECT id FROM users WHERE email = ? AND role = 'patient'").get(email) as { id: number } | undefined;
    if (!u) continue;
    if (db.prepare("SELECT 1 FROM symptom_entries WHERE patient_id = ? AND captured_at < ?").get(u.id, iso(day(-60, 0)))) continue;
    tx(() => {
      for (const [ago, note, items] of entries) {
        const at = iso(day(-ago, 18, (ago * 7) % 60));
        const entry = db
          .prepare("INSERT INTO symptom_entries (patient_id,captured_at,local_date,source,note,status) VALUES (?,?,?,'check-in',?,'saved')")
          .run(u.id, at, at.slice(0, 10), note);
        for (const [code, severity] of items)
          db.prepare("INSERT INTO symptom_items (entry_id,symptom_code,label,severity) VALUES (?,?,?,?)").run(entry.lastInsertRowid, code, symptomLabel(code), severity);
      }
      const first = db
        .prepare(
          `SELECT s.id AS schedule_id, s.start_date, s.times_json, (SELECT MIN(scheduled_at) FROM dose_events WHERE patient_id = ?) AS earliest
           FROM medication_schedules s JOIN medications m ON m.id = s.medication_id WHERE m.patient_id = ? ORDER BY s.id LIMIT 1`
        )
        .get(u.id, u.id) as { schedule_id: number; start_date: string | null; times_json: string; earliest: string | null } | undefined;
      if (!first?.start_date || !first.earliest) return;
      const hour = Number((JSON.parse(first.times_json) as string[])[0]?.slice(0, 2) ?? 7);
      for (let back = 1; back <= 90; back++) {
        const at = iso(day(-back, hour));
        if (at.slice(0, 10) < first.start_date) break;
        if (at.slice(0, 10) >= first.earliest.slice(0, 10)) continue;
        const status = answers[back % answers.length]!;
        const answered = status === "unanswered" ? null : at;
        db.prepare(
          "INSERT INTO dose_events (schedule_id,patient_id,scheduled_at,response_status,responded_at,recorded_at) VALUES (?,?,?,?,?,?)"
        ).run(first.schedule_id, u.id, at, status, answered, answered);
      }
    });
  }
}

/** Two weeks of resting heart rate so Vitals is not empty on a demo. Demo mode only, and only for a patient with no readings. */
function backfillDemoVitals() {
  if (!env.demoMode) return;
  const people = db
    .prepare(
      `SELECT u.id, COALESCE(pp.condition, 'hypo') AS condition FROM users u
       LEFT JOIN patient_profiles pp ON pp.user_id = u.id WHERE u.email IN ('emma@demo.local','grace@demo.local')`
    )
    .all() as { id: number; condition: string }[];
  for (const p of people) {
    const have = (db.prepare("SELECT count(*) AS c FROM sensor_readings WHERE patient_id = ?").get(p.id) as { c: number }).c;
    if (have > 0) continue;
    const base = p.condition === "hyper" ? 88 : 64;
    const drift = p.condition === "hyper" ? -0.5 : 0;
    tx(() => {
      for (let d = 14; d >= 1; d--) {
        const value = Math.round(base + drift * (14 - d) + Math.sin(d * 1.7) * 3);
        db.prepare(
          "INSERT INTO sensor_readings (patient_id, metric, value, unit, recorded_at, source, created_at) VALUES (?,?,?,?,?,?,?)"
        ).run(p.id, "heart_rate", value, "bpm", iso(day(-d, 7, 30)), "Demo watch", iso(new Date()));
      }
    });
  }
}

/**
 * A demo grant is written with a seven-day window, so a database seeded a week
 * ago opens with an expired care team and the clinician screen reads "access
 * ended" — the loop looks broken when it is only stale. On a demo boot, renew
 * the seeded pair when its latest grant has expired. A grant the demo user
 * revoked on purpose is left revoked.
 */
function backfillDemoCare() {
  if (!env.demoMode) return;
  const patient = db
    .prepare("SELECT id FROM users WHERE email = 'grace@demo.local' AND role = 'patient'")
    .get() as { id: number } | undefined;
  const clinician = db
    .prepare("SELECT id FROM users WHERE email = 'james@demo.local' AND role = 'clinician'")
    .get() as { id: number } | undefined;
  if (!patient || !clinician) return;

  const latest = db
    .prepare(
      "SELECT id, expires_at, revoked_at FROM share_grants WHERE patient_id = ? AND clinician_id = ? ORDER BY id DESC LIMIT 1"
    )
    .get(patient.id, clinician.id) as { id: number; expires_at: string; revoked_at: string | null } | undefined;

  let grantId: number | null = null;
  if (!latest) {
    grantId = null;
  } else if (latest.revoked_at) {
    // A grant the demo user revoked on purpose stays revoked.
    return;
  } else if (Date.parse(latest.expires_at) > Date.now()) {
    grantId = latest.id;
  } else {
    const now = new Date();
    const created = db.prepare(
      `INSERT INTO share_grants (patient_id, clinician_id, scope_json, created_at, expires_at, revoked_at, role)
       VALUES (?,?,?,?,?,NULL,'clinician')`
    ).run(patient.id, clinician.id, JSON.stringify({ scope: ["summary", "labs", "original_files"] }), iso(now), iso(new Date(now.getTime() + 7 * 864e5)));
    grantId = Number(created.lastInsertRowid);
    audit(patient.id, patient.id, "share.granted", "share_grant", grantId, { clinician_id: clinician.id, reason: "demo renewal" });
  }

  // An empty thread makes the care screen look unfinished on a first run. Seed
  // one only when the demo patient has written nothing, so real replies are
  // never overwritten.
  if (!grantId) return;
  const written = db.prepare("SELECT count(*) AS c FROM patient_messages WHERE patient_id = ?").get(patient.id) as { c: number };
  if (written.c > 0) return;

  const note = db.prepare(
    "INSERT INTO patient_messages (patient_id, clinician_id, grant_id, body, created_at, read_at, sender_role) VALUES (?,?,?,?,?,?,'clinician')"
  );
  note.run(patient.id, clinician.id, grantId, DEMO_NOTE, iso(day(-2, 10)), iso(day(-2, 12)));
  db.prepare(
    "INSERT INTO patient_messages (patient_id, clinician_id, grant_id, body, created_at, read_at, sender_role) VALUES (?,?,?,?,?,?,'patient')"
  ).run(patient.id, clinician.id, grantId, "Booked for Thursday morning. I will bring the September report too.", iso(day(-1, 8)), iso(day(-1, 9)));
  note.run(patient.id, clinician.id, grantId, "One more thing for the visit: note any morning palpitations in your check-in that week.", iso(day(0, 8)), null);
}

function seedIfEmpty() {
  // A real install starts empty: no demo people, clinic or data.
  if (!env.demoMode) return;
  const seeded = db.prepare("SELECT count(*) c FROM users").get() as { c: number };
  if (seeded.c === 0) seed();
}

/**
 * A clean install has no administrator, so nobody could add the first clinic.
 * With BOOTSTRAP_ADMIN_EMAIL set, create that system administrator without a
 * password and write a one-time setup link to the server log. The link is
 * reissued on every boot until the administrator has chosen a password.
 */
function ensureBootstrapAdmin() {
  if (env.demoMode || !env.bootstrapAdminEmail) return;
  const email = env.bootstrapAdminEmail;
  let user = db.prepare("SELECT id, role, password_hash FROM users WHERE lower(email) = ?").get(email) as
    | { id: number; role: string; password_hash: string | null }
    | undefined;
  if (!user) {
    const anyAdmin = db.prepare("SELECT 1 FROM users WHERE role = 'system_admin' AND password_hash IS NOT NULL").get();
    if (anyAdmin) return;
    const res = db
      .prepare("INSERT INTO users (email, role, display_name) VALUES (?, 'system_admin', ?)")
      .run(email, env.bootstrapAdminName);
    user = { id: Number(res.lastInsertRowid), role: "system_admin", password_hash: null };
    audit(user.id, null, "admin.bootstrapped", "user", user.id);
  }
  if (user.role !== "system_admin" || user.password_hash) return;
  const token = crypto.randomBytes(32).toString("base64url");
  db.prepare("UPDATE users SET reset_token_hash = ?, reset_expires_at = ? WHERE id = ?").run(
    crypto.createHash("sha256").update(token).digest("hex"),
    new Date(Date.now() + 24 * 3600_000).toISOString(),
    user.id
  );
  console.info(
    `[thyrocare] first administrator setup link for ${email} (valid 24 h): ${env.appBaseUrl.replace(/\/$/, "")}/reset-password?token=${encodeURIComponent(token)}`
  );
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

/**
 * Run a group of writes atomically. SQLite has no nested transactions, so a
 * nested call joins the outer one; a failure rolls back the whole group.
 * Used by the care-loop writes that create a grant, consume an invite and
 * notify in one step.
 */
let txDepth = 0;
export function tx<T>(fn: () => T): T {
  if (txDepth > 0) return fn();
  txDepth++;
  db.exec("BEGIN IMMEDIATE");
  try {
    const value = fn();
    db.exec("COMMIT");
    return value;
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // A failed rollback is reported by the original error.
    }
    throw err;
  } finally {
    txDepth--;
  }
}
