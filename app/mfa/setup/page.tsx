import { redirect } from "next/navigation";
import { Secret } from "otpauth";
import { confirmMfaSetup } from "@/app/actions";
import { getUser } from "@/lib/session";
import { totpUri } from "@/lib/totp";
import { db } from "@/lib/db";

export default async function MfaSetup({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const u = await getUser();
  if (!u) redirect("/sign-in");
  const row = db.prepare("SELECT mfa_secret, mfa_enrolled_at FROM users WHERE id = ?").get(u.id) as
    | { mfa_secret: string | null; mfa_enrolled_at: string | null }
    | undefined;
  if (!row) redirect("/sign-in");
  let secret = row.mfa_secret;
  if (!secret) {
    secret = new Secret({ size: 20 }).base32;
    db.prepare("UPDATE users SET mfa_secret = ? WHERE id = ?").run(secret, u.id);
  }
  return (
    <div className="signin">
      <div className="signin-lockup">
        <span className="brand">ThyroCare</span>
      </div>
      <h1>{row.mfa_enrolled_at ? "Authenticator is on" : "Add an authenticator"}</h1>
      <p className="sub">
        {row.mfa_enrolled_at
          ? "This account asks for a six-digit code at sign-in."
          : "Scan the setup URI in your authenticator app, then confirm a code below."}
      </p>
      <code className="small" style={{ display: "block", wordBreak: "break-all", marginBottom: 18 }}>
        {totpUri(secret, u.email)}
      </code>
      {sp.error === "code" && (
        <div className="toast toast--error" style={{ margin: "0 0 14px" }}>
          That code did not match. Check the app clock and try the next code.
        </div>
      )}
      <form action={confirmMfaSetup} className="stack">
        <div className="field">
          <label htmlFor="code">Six-digit code</label>
          <input className="input" id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required />
        </div>
        <button className="btn btn--primary" type="submit">
          {row.mfa_enrolled_at ? "Verify" : "Turn on two-step"}
        </button>
      </form>
    </div>
  );
}
