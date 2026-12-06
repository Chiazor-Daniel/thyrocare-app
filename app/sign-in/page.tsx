import Link from "next/link";
import { demoSignIn, signIn } from "@/app/actions";
import { getUser } from "@/lib/session";
import { db } from "@/lib/db";
import { env } from "@/lib/env";

const ERRORS: Record<string, string> = {
  invalid: "Email or password is not recognised.",
  mfa: "That sign-in attempt expired. Start again.",
  throttled: "Too many attempts. Wait a few minutes before trying again.",
};

export default async function SignIn({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const current = await getUser();
  const people = env.demoMode
    ? (db.prepare("SELECT id, display_name, role FROM users WHERE is_demo = 1 ORDER BY role DESC, display_name").all() as {
        id: number;
        display_name: string;
        role: string;
      }[])
    : [];
  return (
    <div className="signin">
      <div className="signin-lockup">
        <span className="mark" aria-hidden="true">
          <svg viewBox="0 0 44 44" fill="none">
            <ellipse cx="16.5" cy="22" rx="8" ry="11" fill="rgba(255, 173, 113, 0.14)" stroke="currentColor" strokeWidth="2" />
            <ellipse cx="27.5" cy="22" rx="8" ry="11" fill="rgba(255, 173, 113, 0.14)" stroke="currentColor" strokeWidth="2" />
          </svg>
        </span>
        <span className="brand">ThyroCare</span>
      </div>
      <h1>Sign in</h1>
      <p className="sub">Your thyroid history, check-ins and shared records.</p>
      {current && (
        <p className="small" style={{ marginBottom: 14 }}>
          Signed in as <b>{current.display_name}</b>.{" "}
          <Link className="link" href={current.role === "clinician" ? "/clinician" : "/thyroid"} style={{ color: "var(--apricot)" }}>
            Continue
          </Link>{" "}
          or sign in as someone else below.
        </p>
      )}
      {sp.error && ERRORS[sp.error] && (
        <div className="toast" style={{ margin: "0 0 14px" }}>
          {ERRORS[sp.error]}
        </div>
      )}
      <form action={signIn} className="stack" style={{ marginBottom: 22 }}>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input className="input" id="email" name="email" type="email" autoComplete="username" required />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input className="input" id="password" name="password" type="password" autoComplete="current-password" required />
        </div>
        <button className="btn btn-primary" type="submit">
          Sign in
        </button>
      </form>
      {people.length > 0 && (
        <>
          <p className="field-label" style={{ marginBottom: 10 }}>
            Demo accounts — one click
          </p>
          <div className="stack">
            {people.map((p) => (
              <form action={demoSignIn} key={p.id}>
                <button className="id-card" name="user" value={p.id} type="submit">
                  <span className="av">{p.display_name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</span>
                  <span className="t">
                    <span className="n" style={{ display: "block" }}>
                      {p.display_name}
                    </span>
                    <span className="r">
                      {p.role === "clinician" ? "Clinician · Lagos Endocrine Clinic" : p.id === 2 ? "Patient · has shared records" : "Patient · demo data"}
                    </span>
                  </span>
                  <span className="arrow">→</span>
                </button>
              </form>
            ))}
          </div>
        </>
      )}
      <p className="demo-note">
        Every name, medicine, symptom and lab result here is made up. This is a student prototype, not a medical device. Patients grant and revoke
        access; clinicians only see patients who shared.
      </p>
    </div>
  );
}
