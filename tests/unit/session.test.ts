import { beforeEach, describe, expect, it, vi } from "vitest";

const jar = new Map<string, string>();

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));

vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
}));

const { clearUser, getUser, homeFor, requireClinician, requirePatient, setUser } = await import("@/lib/session");
const { db } = await import("@/lib/db");

beforeEach(() => jar.clear());

describe("session cookie", () => {
  it("reads nobody without a cookie", async () => {
    expect(await getUser()).toBeNull();
  });

  it("round-trips a user", async () => {
    await setUser(1);
    expect((await getUser())?.role).toBe("patient");
    await clearUser();
    expect(await getUser()).toBeNull();
  });

  it("rejects malformed and unknown ids", async () => {
    jar.set("tc_uid", "not-a-number");
    expect(await getUser()).toBeNull();
    jar.set("tc_uid", "0");
    expect(await getUser()).toBeNull();
    jar.set("tc_uid", "9999");
    expect(await getUser()).toBeNull();
  });
});

describe("guards", () => {
  it("sends anonymous users to sign-in", async () => {
    await expect(requirePatient()).rejects.toThrow("REDIRECT:/sign-in");
    await expect(requireClinician()).rejects.toThrow("REDIRECT:/sign-in");
  });

  it("sends each role to its own home", async () => {
    await setUser(3);
    await expect(requirePatient()).rejects.toThrow("REDIRECT:/clinician");
    await setUser(1);
    await expect(requireClinician()).rejects.toThrow("REDIRECT:/thyroid");
    expect((await requirePatient()).id).toBe(1);
  });
});

describe("homeFor", () => {
  it("picks the right landing page", async () => {
    expect(await homeFor(null)).toBe("/sign-in");
    expect(await homeFor({ id: 3, email: "c@demo.local", role: "clinician", display_name: "Clinician" })).toBe("/clinician");
    const patient = { id: 2, email: "p2@demo.local", role: "patient" as const, display_name: "Patient" };
    db.prepare("UPDATE patient_profiles SET setup_complete = 0 WHERE user_id = 2").run();
    expect(await homeFor(patient)).toBe("/setup");
    db.prepare("UPDATE patient_profiles SET setup_complete = 1 WHERE user_id = 2").run();
    expect(await homeFor(patient)).toBe("/thyroid");
  });
});
