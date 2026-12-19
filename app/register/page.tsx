import Link from "next/link";
import type { Metadata } from "next";
import { register } from "@/app/actions";
import BrandMark from "@/components/BrandMark";

const ERRORS: Record<string, string> = {
  fields: "Check your name, email and password. Passwords need at least 10 characters.",
  exists: "An account with that email already exists. Sign in instead.",
  throttled: "Too many attempts. Wait a few minutes before trying again.",
};

export const metadata: Metadata = { title: "Create your record · ThyroCare" };

export default async function Register({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  return (
    <div className="signin">
      <BrandMark />
      <h1>Create your patient account</h1>
      <p className="sub">Your symptoms, doses and labs in one place. You choose who sees it.</p>
      <p className="small" style={{ marginBottom: 18 }}>
        This is for patients. Clinicians and clinic staff are invited by their clinic, so they do not register here.
      </p>
      {sp.error && ERRORS[sp.error] && (
        <div className="toast toast--error" style={{ margin: "0 0 14px" }}>
          {ERRORS[sp.error]}
        </div>
      )}
      <form action={register} className="stack" style={{ marginBottom: 22 }}>
        <div className="field">
          <label htmlFor="displayName">Name</label>
          <input className="input" id="displayName" name="displayName" autoComplete="name" maxLength={80} required />
        </div>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input className="input" id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input className="input" id="password" name="password" type="password" autoComplete="new-password" minLength={10} required />
          <span className="form-help">At least 10 characters.</span>
        </div>
        <button className="btn btn--primary" type="submit">
          Create account
        </button>
      </form>
      <p className="small" style={{ marginBottom: 18 }}>
        Already have an account?{" "}
        <Link className="link" href="/sign-in" style={{ color: "var(--apricot)" }}>
          Sign in
        </Link>
      </p>
      <p className="demo-note">
        Next you review your condition, time zone and contact preference. Consent is asked before any health data is stored.
      </p>
    </div>
  );
}
