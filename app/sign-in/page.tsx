import Link from "next/link";
import { signIn } from "@/app/actions";
import { getUser } from "@/lib/session";
import { db } from "@/lib/db";

export default async function SignIn({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const current = await getUser();
  const people = db.prepare("SELECT id, display_name, role FROM users ORDER BY role DESC, display_name").all() as {
    id: number;
    display_name: string;
    role: string;
  }[];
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
      <p className="sub">Demo prototype. Pick an identity; no password.</p>
      {current && (
        <p className="small" style={{ marginBottom: 14 }}>
          Signed in as <b>{current.display_name}</b>.{" "}
          <Link className="link" href={"/thyroid"} style={{ color: "var(--apricot)" }}>
            Continue
          </Link>{" "}
          or pick someone else below.
        </p>
      )}
      {sp.error && <div className="toast" style={{ margin: "0 0 14px" }}>That identity could not be found.</div>}
      <div className="stack">
        {people.map((p) => (
          <form action={signIn} key={p.id}>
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
      <p className="demo-note">
        Every name, medicine, symptom and lab result here is made up. This is a student prototype, not a medical device. Patients grant and revoke
        access; clinicians only see patients who shared.
      </p>
    </div>
  );
}
