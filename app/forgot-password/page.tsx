import Link from "next/link";
import type { Metadata } from "next";
import { requestPasswordReset } from "@/app/actions";
import BrandMark from "@/components/BrandMark";

const ERRORS: Record<string, string> = {
  email: "Enter the email you signed up with.",
  throttled: "Too many requests. Wait a few minutes before trying again.",
};

export const metadata: Metadata = { title: "Reset your password · ThyroCare" };

export default async function ForgotPassword({
  searchParams,
}: {
  searchParams: Promise<{ sent?: string; dev?: string; error?: string }>;
}) {
  const sp = await searchParams;
  const devLink = sp.sent === "1" && sp.dev ? `/reset-password?token=${encodeURIComponent(sp.dev)}` : null;
  return (
    <div className="signin">
      <BrandMark />
      <h1>Reset your password</h1>
      <p className="sub">We send a one-time link that expires after an hour.</p>
      {sp.sent === "1" ? (
        <div className="toast" style={{ margin: "0 0 14px" }}>
          If that email has an account, a reset link is on its way.
        </div>
      ) : (
        <>
          {sp.error && ERRORS[sp.error] && (
            <div className="toast toast--error" style={{ margin: "0 0 14px" }}>
              {ERRORS[sp.error]}
            </div>
          )}
          <form action={requestPasswordReset} className="stack" style={{ marginBottom: 22 }}>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input className="input" id="email" name="email" type="email" autoComplete="username" required />
            </div>
            <button className="btn btn--primary" type="submit">
              Send reset link
            </button>
          </form>
        </>
      )}
      {devLink && (
        <p className="small" style={{ marginBottom: 18 }}>
          Development only — no email is sent locally.{" "}
          <Link className="link" href={devLink} style={{ color: "var(--apricot)" }}>
            Open the reset link
          </Link>
        </p>
      )}
      <p className="small" style={{ marginBottom: 18 }}>
        <Link className="link" href="/sign-in" style={{ color: "var(--apricot)" }}>
          Back to sign in
        </Link>
      </p>
      <p className="demo-note">The link works once and is invalidated when the password changes.</p>
    </div>
  );
}
