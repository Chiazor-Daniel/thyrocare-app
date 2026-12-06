import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";

export type Role = "patient" | "clinician";
export type User = { id: number; email: string; role: Role; display_name: string };

const COOKIE = "tc_uid";

export async function getUser(): Promise<User | null> {
  const raw = (await cookies()).get(COOKIE)?.value;
  if (!raw) return null;
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) return null;
  return (db.prepare("SELECT * FROM users WHERE id = ?").get(id) as User) ?? null;
}

export async function setUser(id: number) {
  (await cookies()).set(COOKIE, String(id), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

export async function clearUser() {
  (await cookies()).delete(COOKIE);
}

export async function requirePatient(): Promise<User> {
  const u = await getUser();
  if (!u) redirect("/sign-in");
  if (u.role !== "patient") redirect("/clinician");
  return u;
}

export async function requireClinician(): Promise<User> {
  const u = await getUser();
  if (!u) redirect("/sign-in");
  if (u.role !== "clinician") redirect("/thyroid");
  return u;
}

export async function homeFor(u: User | null) {
  if (!u) return "/sign-in";
  if (u.role === "clinician") return "/clinician";
  const p = db.prepare("SELECT setup_complete FROM patient_profiles WHERE user_id = ?").get(u.id) as
    | { setup_complete: number }
    | undefined;
  return p?.setup_complete ? "/thyroid" : "/setup";
}
