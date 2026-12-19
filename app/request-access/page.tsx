import Link from "next/link";
import type { Metadata } from "next";
import { requestClinicAccess } from "@/app/actions";
import BrandMark from "@/components/BrandMark";

export const metadata: Metadata = { title: "Request clinic access · ThyroCare" };

const ERRORS: Record<string, string> = {
  fields: "Check your name, email and clinic, then try again.",
  throttled: "Too many requests. Please try again in a little while.",
};

export default async function RequestAccess({ searchParams }: { searchParams: Promise<{ sent?: string; error?: string }> }) {
  const sp = await searchParams;
  return (
    <div className="signin">
      <BrandMark />
      <h1>Request clinic access</h1>
      <p className="sub">
        For clinics and hospitals. We set up your clinic and a first administrator, who then invites your clinicians. Patients keep control of
        their own records.
      </p>
      {sp.sent === "1" ? (
        <>
          <div className="toast" role="status">Thanks. We have your request and will reply to the email you gave.</div>
          <p className="small" style={{ marginTop: 18 }}>
            <Link className="link" href="/" style={{ color: "var(--apricot)" }}>Back to ThyroCare</Link>
          </p>
        </>
      ) : (
        <>
          {sp.error && ERRORS[sp.error] && <div className="toast toast--error" role="alert" style={{ margin: "0 0 14px" }}>{ERRORS[sp.error]}</div>}
          <form action={requestClinicAccess} className="stack" style={{ marginBottom: 22 }}>
            <div className="field">
              <label htmlFor="name">Your name</label>
              <input className="input" id="name" name="name" autoComplete="name" maxLength={80} required />
            </div>
            <div className="field">
              <label htmlFor="email">Work email</label>
              <input className="input" id="email" name="email" type="email" autoComplete="email" maxLength={254} required />
            </div>
            <div className="field">
              <label htmlFor="organisation">Clinic or hospital</label>
              <input className="input" id="organisation" name="organisation" maxLength={120} required />
            </div>
            <div className="field">
              <label htmlFor="roleTitle">Your role <span className="muted">(optional)</span></label>
              <input className="input" id="roleTitle" name="roleTitle" maxLength={80} placeholder="Consultant, practice manager…" />
            </div>
            <div className="field">
              <label htmlFor="message">Anything we should know <span className="muted">(optional)</span></label>
              <textarea className="input" id="message" name="message" rows={3} maxLength={1000} />
            </div>
            <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: "-9999px", height: 0, width: 0, opacity: 0 }} />
            <button className="btn btn--primary" type="submit">Send request</button>
          </form>
          <p className="small">
            Patient? <Link className="link" href="/register" style={{ color: "var(--apricot)" }}>Create your account</Link>
          </p>
        </>
      )}
    </div>
  );
}
