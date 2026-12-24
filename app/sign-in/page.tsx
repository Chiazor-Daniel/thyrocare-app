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

const DEMO_ROLE: Record<string, string> = {
  clinician: "Clinician, Berlin Endocrine Clinic",
  clinic_admin: "Clinic administrator",
  system_admin: "System administrator",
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
  const demoFirst = sp.demo === "1" && people.length > 0;
  const demo = people.length > 0 && (
    <>
      <div className="demo-people">
        {people.map((p) => (
          <form action={demoSignIn} key={p.id}>
            <button className="id-card" name="user" value={p.id} type="submit">
              <span className="av" aria-hidden="true">{p.display_name.replace(/^Dr\.? /, "").split(" ").map((w) => w[0]).slice(0, 2).join("")}</span>
              <span className="t">
                <span className="n">{p.display_name}</span>
                <span className="r">{DEMO_ROLE[p.role] ?? (p.id === 2 ? "Patient who shares with Dr Whitmore" : "Patient, not shared with anyone yet")}</span>
              </span>
              <span className="arrow" aria-hidden="true">→</span>
            </button>
          </form>
        ))}
      </div>
      <p className="tiny">Every name, medicine and lab result here is made up. ThyroCare is a student prototype, not a medical device.</p>
    </>
  );
  const form = (
    <>
      <form action={signIn} className="stack signin-form">
        <div className="field">
          <label htmlFor="email">Email</label>
          <input className="input" id="email" name="email" type="email" autoComplete="username" required />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input className="input" id="password" name="password" type="password" autoComplete="current-password" required />
        </div>
        <button className={`btn ${demoFirst ? "btn--secondary" : "btn--primary"}`} type="submit">Sign in</button>
      </form>
      <p className="small signin-links">
        <Link className="link" href="/register">Create an account</Link>
        <Link className="link" href="/forgot-password">Forgot password?</Link>
      </p>
    </>
  );

  return (
    <div className="signin">
      <BrandMark />
      <h1>{demoFirst ? "Look around as" : "Sign in"}</h1>
      <p className="sub">{demoFirst ? "Pick a person. You are signed in right away." : "Your thyroid history, check-ins and shared records."}</p>
      {current && (
        <p className="small signin-current">
          Signed in as <b>{current.display_name}</b>.{" "}
          <Link className="link link--inline" href={await homeFor(current)}>Continue</Link>
        </p>
      )}
      {sp.error && ERRORS[sp.error] && (
        <div className="toast toast--error" role="alert" style={{ margin: "0 0 14px" }}>
          {ERRORS[sp.error]}
          {sp.error === "invalid" && env.demoMode && <> Demo accounts use the password <b>{env.demoPassword}</b>.</>}
        </div>
      )}
      {sp.reset === "1" && (
        <div className="toast" role="status" style={{ margin: "0 0 14px" }}>Password updated. Sign in with your new password.</div>
      )}
      {demoFirst ? (
        <>
          {demo}
          <details className="fold" style={{ marginTop: 18 }}>
            <summary>Sign in with your own account</summary>
            {form}
          </details>
        </>
      ) : (
        <>
          {form}
          {demo && (
            <details className="fold">
              <summary>Explore with a demo person</summary>
              {demo}
            </details>
          )}
        </>
      )}
    </div>
  );
}
