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

const {
  bumpSessionVersion,
  clearUser,
  getUser,
  homeFor,
  requireClinicAdmin,
  requireClinician,
  requirePatient,
  requireSystemAdmin,
  setUser,
  signSession,
  verifySession,
} = await import("@/lib/session");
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

  it("ignores the pre-upgrade raw-id cookie", async () => {
    jar.set("tc_uid", "1");
    expect(await getUser()).toBeNull();
  });

  it("rejects tampered, expired and unknown sessions", async () => {
    await setUser(1);
    const good = jar.get("tc_session")!;
    jar.set("tc_session", good.replace(/.$/, (c) => (c === "A" ? "B" : "A")));
    expect(await getUser()).toBeNull();

    jar.set("tc_session", signSession(1, 0, Date.now() - 1000));
    expect(await getUser()).toBeNull();

    jar.set("tc_session", signSession(9999, 0));
    expect(await getUser()).toBeNull();
  });

  it("invalidates older cookies when the session version is bumped", async () => {
    await setUser(1);
    expect(await getUser()).not.toBeNull();
    bumpSessionVersion(1);
    expect(await getUser()).toBeNull();
  });
});

describe("token format", () => {
  it("round-trips a signed payload and rejects a different secret", () => {
    const token = signSession(7, 3);
    expect(verifySession(token)).toEqual({ id: 7, version: 3 });
    expect(verifySession(token, "another-secret-that-is-long-enough")).toBeNull();
    expect(verifySession("garbage")).toBeNull();
    expect(verifySession(undefined)).toBeNull();
  });
});

describe("guards", () => {
  it("sends anonymous users to sign-in", async () => {
    await expect(requirePatient()).rejects.toThrow("REDIRECT:/sign-in");
    await expect(requireClinician()).rejects.toThrow("REDIRECT:/sign-in");
    await expect(requireClinicAdmin()).rejects.toThrow("REDIRECT:/sign-in");
    await expect(requireSystemAdmin()).rejects.toThrow("REDIRECT:/sign-in");
  });

  it("sends each role to its own home", async () => {
    await setUser(3);
    await expect(requirePatient()).rejects.toThrow("REDIRECT:/clinician");
    await expect(requireClinicAdmin()).rejects.toThrow("REDIRECT:/clinician");
    await setUser(1);
    await expect(requireClinician()).rejects.toThrow("REDIRECT:/thyroid");
    await expect(requireClinicAdmin()).rejects.toThrow("REDIRECT:/thyroid");
    expect((await requirePatient()).id).toBe(1);
    await setUser(4);
    await expect(requirePatient()).rejects.toThrow("REDIRECT:/clinic-admin");
    expect((await requireClinicAdmin()).id).toBe(4);
    await setUser(5);
    await expect(requireClinicAdmin()).rejects.toThrow("REDIRECT:/system-admin");
    expect((await requireSystemAdmin()).id).toBe(5);
  });

  it("ends a suspended clinician's session mid-use", async () => {
    await setUser(3);
    expect(await getUser()).not.toBeNull();
    db.prepare("UPDATE clinician_profiles SET account_status = 'suspended' WHERE user_id = 3").run();
    expect(await getUser()).toBeNull();
    db.prepare("UPDATE clinician_profiles SET account_status = 'active' WHERE user_id = 3").run();
    expect(await getUser()).not.toBeNull();
  });
});

describe("homeFor", () => {
  it("picks the right landing page", async () => {
    expect(await homeFor(null)).toBe("/sign-in");
    expect(await homeFor({ id: 3, email: "c@demo.local", role: "clinician", display_name: "Clinician" })).toBe("/clinician");
    expect(await homeFor({ id: 4, email: "a@demo.local", role: "clinic_admin", display_name: "Admin" })).toBe("/clinic-admin");
    expect(await homeFor({ id: 5, email: "o@demo.local", role: "system_admin", display_name: "Ops" })).toBe("/system-admin");
    const patient = { id: 2, email: "p2@demo.local", role: "patient" as const, display_name: "Patient" };
    db.prepare("UPDATE patient_profiles SET setup_complete = 0 WHERE user_id = 2").run();
    expect(await homeFor(patient)).toBe("/setup");
    db.prepare("UPDATE patient_profiles SET setup_complete = 1 WHERE user_id = 2").run();
    expect(await homeFor(patient)).toBe("/thyroid");
  });
});
