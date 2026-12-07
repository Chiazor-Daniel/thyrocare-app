import Link from "next/link";
import { redirect } from "next/navigation";
import { verifyMfa } from "@/app/actions";
import { pendingMfaUser } from "@/lib/session";

export default async function Mfa({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const pending = await pendingMfaUser();
  if (!pending) redirect("/sign-in");
  return (
    <div className="signin">
      <div className="signin-lockup">
        <span className="brand">ThyroCare</span>
      </div>
      <h1>Two-step check</h1>
      <p className="sub">Enter the six-digit code from your authenticator app.</p>
      {sp.error === "throttled" && (
        <div className="toast toast--error" style={{ margin: "0 0 14px" }}>
          Too many codes. Wait a few minutes before trying again.
        </div>
      )}
      {sp.error === "code" && (
        <div className="toast toast--error" style={{ margin: "0 0 14px" }}>
          That code did not match. Codes change every 30 seconds.
        </div>
      )}
      <form action={verifyMfa} className="stack">
        <div className="field">
          <label htmlFor="code">Authentication code</label>
          <input className="input" id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus />
        </div>
        <button className="btn btn--primary" type="submit">
          Verify and continue
        </button>
      </form>
      <p className="demo-note" style={{ marginTop: 18 }}>
        Not your device? <Link className="link" href="/sign-in">Start over</Link>.
      </p>
    </div>
  );
}
