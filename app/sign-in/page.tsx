import Link from "next/link";
import { demoSignIn, signIn } from "@/app/actions";
import BrandMark from "@/components/BrandMark";
import { getUser, homeFor } from "@/lib/session";
import { db } from "@/lib/db";
import { env } from "@/lib/env";

const ERRORS: Record<string, string> = {
  invalid: "Email or password is not recognised.",
  mfa: "That sign-in attempt expired. Start again.",
  throttled: "Too many attempts. Wait a few minutes before trying again.",
  suspended: "This account is suspended. Contact your clinic administrator.",
};

export default async function SignIn({ searchParams }: { searchParams: Promise<{ error?: string; reset?: string; demo?: string }> }) {
  const sp = await searchParams;
  const current = await getUser();
  const people = env.demoMode
    ? (db
        .prepare(
          `SELECT id, display_name, role FROM users WHERE is_demo = 1
           ORDER BY CASE role WHEN 'patient' THEN 0 WHEN 'clinician' THEN 1 WHEN 'clinic_admin' THEN 2 ELSE 3 END, display_name`
        )
        .all() as {
        id: number;
        display_name: string;
        role: string;
      }[])
    : [];
  return (
    <div className="signin">
      <BrandMark />
      <h1>Sign in</h1>
      <p className="sub">Your thyroid history, check-ins and shared records.</p>
      {current && (
        <p className="small signin-current">
          Signed in as <b>{current.display_name}</b>.{" "}
          <Link className="link link--inline" href={await homeFor(current)}>
            Continue
          </Link>{" "}
          or sign in as someone else below.
        </p>
      )}
      {sp.error && ERRORS[sp.error] && (
        <div className="toast toast--error" style={{ margin: "0 0 14px" }}>
          {ERRORS[sp.error]}
          {sp.error === "invalid" && env.demoMode && (
            <>
              {" "}
              Every demo account uses the password <b>{env.demoPassword}</b>, or use a one-click card below.
            </>
          )}
        </div>
      )}
      {sp.reset === "1" && (
        <div className="toast" style={{ margin: "0 0 14px" }}>
          Password updated. Sign in with your new password.
        </div>
      )}
      <form action={signIn} className="stack signin-form">
        <div className="field">
          <label htmlFor="email">Email</label>
          <input className="input" id="email" name="email" type="email" autoComplete="username" required />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input className="input" id="password" name="password" type="password" autoComplete="current-password" required />
        </div>
        <button className="btn btn--primary" type="submit">
          Sign in
        </button>
      </form>
      <p className="small signin-links">
        <Link className="link" href="/register" style={{ color: "var(--accent-text)" }}>
          Create an account
        </Link>
        <Link className="link" href="/forgot-password" style={{ color: "var(--accent-text)" }}>
          Forgot password?
        </Link>
      </p>
      {people.length > 0 && (
        <details className="demo-showcase" open={sp.demo === "1"}>
          <summary>
            <span>Explore the demo</span>
            <span className="small">One click as a patient, clinician or hospital admin</span>
          </summary>
          <p className="demo-note">
            Every demo account uses the password <b>{env.demoPassword}</b>. The cards below sign you in without typing it.
          </p>
          <div className="stack demo-list">
            {people.map((p) => (
              <form action={demoSignIn} key={p.id}>
                <button className="id-card" name="user" value={p.id} type="submit">
                  <span className="av">{p.display_name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</span>
                  <span className="t">
                    <span className="n" style={{ display: "block" }}>
                      {p.display_name}
                    </span>
                    <span className="r">
                      {p.role === "clinician"
                        ? "Clinician · Lagos Endocrine Clinic"
                        : p.role === "clinic_admin"
                          ? "Clinic administrator · staff and settings"
                          : p.role === "system_admin"
                            ? "System administrator · clinic setup"
                            : p.id === 2
                              ? "Patient · has shared records"
                              : "Patient · demo data"}
                    </span>
                  </span>
                  <span className="arrow">→</span>
                </button>
              </form>
            ))}
          </div>
          <p className="demo-note">
            Every name, medicine, symptom and lab result here is made up. This is a student prototype, not a medical device. Patients grant and
            revoke access; clinicians only see patients who shared.
          </p>
        </details>
      )}
    </div>
  );
}
