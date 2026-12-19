import crypto from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";
import { env } from "./env";

export type Role = "patient" | "clinician" | "clinic_admin" | "system_admin";
export type User = { id: number; email: string; role: Role; display_name: string };

const COOKIE = "tc_session";
const MFA_COOKIE = "tc_mfa";
const LEGACY_COOKIE = "tc_uid";
const TTL_MS = 30 * 864e5;
const MFA_TTL_MS = 10 * 60e3;

/** Cookie value: `<id>.<session_version>.<expires>.<hmac>`. */
export function signSession(id: number, version: number, expires = Date.now() + TTL_MS, secret = env.sessionSecret): string {
  const payload = `${id}.${version}.${expires}`;
  return `${payload}.${hmac(payload, secret)}`;
}

export function verifySession(value: string | undefined, secret = env.sessionSecret): { id: number; version: number } | null {
  if (!value) return null;
  const [id, version, expires, mac] = value.split(".");
  if (!id || !version || !expires || !mac) return null;
  const expected = hmac(`${id}.${version}.${expires}`, secret);
  if (mac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  if (Number(expires) < Date.now()) return null;
  return { id: Number(id), version: Number(version) };
}

function hmac(payload: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(payload).digest("base64url");
}

const cookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  secure: env.cookieSecure,
};

/** Starts a session for a user; the version pins the cookie to the current credential state. */
export async function setUser(id: number) {
  const row = db.prepare("SELECT session_version FROM users WHERE id = ?").get(id) as { session_version: number | null } | undefined;
  const version = row?.session_version ?? 0;
  const store = await cookies();
  store.set(COOKIE, signSession(id, version), { ...cookieOptions, maxAge: TTL_MS / 1000 });
  // Pre-upgrade cookies carried a raw user id; drop them on the next sign-in.
  store.delete(LEGACY_COOKIE);
}

/** Signs a user out of every device: old cookies fail the version check. */
export function bumpSessionVersion(id: number) {
  db.prepare("UPDATE users SET session_version = COALESCE(session_version, 0) + 1 WHERE id = ?").run(id);
}

export async function clearUser() {
  (await cookies()).delete(COOKIE);
}

/** Pending MFA step: `<id>.<expires>.<hmac>`, valid for ten minutes. */
export async function setPendingMfa(id: number) {
  const payload = `${id}.${Date.now() + MFA_TTL_MS}`;
  (await cookies()).set(MFA_COOKIE, `${payload}.${hmac(payload, env.sessionSecret)}`, { ...cookieOptions, maxAge: MFA_TTL_MS / 1000 });
}

export function verifyPendingMfa(value: string | undefined): number | null {
  if (!value) return null;
  const [id, expires, mac] = value.split(".");
  if (!id || !expires || !mac) return null;
  const expected = hmac(`${id}.${expires}`, env.sessionSecret);
  if (mac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  if (Number(expires) < Date.now()) return null;
  return Number(id);
}

export async function pendingMfaUser(): Promise<number | null> {
  return verifyPendingMfa((await cookies()).get(MFA_COOKIE)?.value);
}

export async function clearPendingMfa() {
  (await cookies()).delete(MFA_COOKIE);
}

type SessionRow = User & { session_version: number | null; account_status: string | null };

/** A suspended clinician's session dies on the next request, not only at sign-in. */
function toUser(row: SessionRow | undefined): User | null {
  if (!row) return null;
  if (row.role === "clinician" && row.account_status === "suspended") return null;
  return { id: row.id, email: row.email, role: row.role, display_name: row.display_name };
}

function sessionRow(id: number): SessionRow | undefined {
  return db
    .prepare("SELECT u.*, cp.account_status FROM users u LEFT JOIN clinician_profiles cp ON cp.user_id = u.id WHERE u.id = ?")
    .get(id) as SessionRow | undefined;
}

export async function getUser(): Promise<User | null> {
  const store = await cookies();
  const session = verifySession(store.get(COOKIE)?.value);
  if (!session) return null;
  const row = sessionRow(session.id);
  if (!row || (row.session_version ?? 0) !== session.version) return null;
  return toUser(row);
}

/** Route handlers can validate the same cookie without the server-component store. */
export function userFromRequest(req: Request): User | null {
  const raw = req.headers
    .get("cookie")
    ?.split(";")
    .map((c) => c.trim().split("="))
    .find(([k]) => k === COOKIE)?.[1];
  const session = verifySession(raw ? decodeURIComponent(raw) : undefined);
  if (!session) return null;
  const row = sessionRow(session.id);
  if (!row || (row.session_version ?? 0) !== session.version) return null;
  return toUser(row);
}

/**
 * With MFA_ENFORCED, staff accounts (everyone but patients) must have confirmed an authenticator
 * before they can use the app. The seeded demo clinician carries the configured demo secret.
 */
export function needsMfaEnrolment(id: number, role: Role): boolean {
  if (!env.mfaEnforced || role === "patient") return false;
  const r = db.prepare("SELECT mfa_secret, mfa_enrolled_at, is_demo FROM users WHERE id = ?").get(id) as
    | { mfa_secret: string | null; mfa_enrolled_at: string | null; is_demo: number | null }
    | undefined;
  if (!r) return false;
  // Only the seeded demo secret counts as enrolled without confirmation; a secret generated by visiting /mfa/setup does not.
  return !(r.mfa_enrolled_at || (r.is_demo && env.demoMfaSecret && r.mfa_secret === env.demoMfaSecret));
}

export async function requirePatient(): Promise<User> {
  const u = await getUser();
  if (!u) redirect("/sign-in");
  if (u.role !== "patient") redirect(await homeFor(u));
  return u;
}

export async function requireClinician(): Promise<User> {
  const u = await getUser();
  if (!u) redirect("/sign-in");
  if (u.role !== "clinician") redirect(await homeFor(u));
  if (needsMfaEnrolment(u.id, u.role)) redirect("/mfa/setup");
  return u;
}

export async function requireClinicAdmin(): Promise<User> {
  const u = await getUser();
  if (!u) redirect("/sign-in");
  if (u.role !== "clinic_admin") redirect(await homeFor(u));
  if (needsMfaEnrolment(u.id, u.role)) redirect("/mfa/setup");
  return u;
}

export async function requireSystemAdmin(): Promise<User> {
  const u = await getUser();
  if (!u) redirect("/sign-in");
  if (u.role !== "system_admin") redirect(await homeFor(u));
  if (needsMfaEnrolment(u.id, u.role)) redirect("/mfa/setup");
  return u;
}

export async function homeFor(u: User | null) {
  if (!u) return "/sign-in";
  if (u.role === "clinician") return "/clinician";
  if (u.role === "clinic_admin") return "/clinic-admin";
  if (u.role === "system_admin") return "/system-admin";
  const p = db.prepare("SELECT setup_complete FROM patient_profiles WHERE user_id = ?").get(u.id) as
    | { setup_complete: number }
    | undefined;
  return p?.setup_complete ? "/thyroid" : "/setup";
}
