import Link from "next/link";
import type { Metadata } from "next";
import { resetPassword } from "@/app/actions";
import BrandMark from "@/components/BrandMark";

const ERRORS: Record<string, string> = {
  fields: "Use at least 10 characters and make both passwords match.",
  invalid: "This reset link has expired or was already used. Request a new one.",
};

export const metadata: Metadata = { title: "Choose a new password · ThyroCare" };

export default async function ResetPassword({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const sp = await searchParams;
  const token = sp.token ?? "";
  return (
    <div className="signin">
      <BrandMark />
      <h1>Choose a new password</h1>
      {!token ? (
        <p className="sub">
          This reset link is incomplete.{" "}
          <Link className="link" href="/forgot-password" style={{ color: "var(--accent-text)" }}>
            Request a new one
          </Link>
          .
        </p>
      ) : (
        <>
          <p className="sub">Your other sessions are signed out when the password changes.</p>
          {sp.error && ERRORS[sp.error] && (
            <div className="toast toast--error" style={{ margin: "0 0 14px" }}>
              {ERRORS[sp.error]}
            </div>
          )}
          <form action={resetPassword} className="stack" style={{ marginBottom: 22 }}>
            <input type="hidden" name="token" value={token} />
            <div className="field">
              <label htmlFor="password">New password</label>
              <input
                className="input"
                id="password"
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={10}
                required
              />
              <span className="form-help">At least 10 characters.</span>
            </div>
            <div className="field">
              <label htmlFor="confirm">Repeat password</label>
              <input
                className="input"
                id="confirm"
                name="confirm"
                type="password"
                autoComplete="new-password"
                minLength={10}
                required
              />
            </div>
            <button className="btn btn--primary" type="submit">
              Save password
            </button>
          </form>
        </>
      )}
    </div>
  );
}
