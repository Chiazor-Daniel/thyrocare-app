import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import BrandMark from "@/components/BrandMark";
import { getUser, homeFor } from "@/lib/session";

const ROLES = [
  {
    name: "Patient",
    body: "Registers, checks in, uploads lab files and decides which clinician sees the record, and for how long.",
  },
  {
    name: "Clinician",
    body: "Opens only the patients who granted access, within the granted scope and time. Every read is audited.",
  },
  {
    name: "Clinic administrator",
    body: "Invites and suspends that clinic's clinicians. This role never sees patient health data.",
  },
  {
    name: "System administrator",
    body: "Runs accounts, clinics and runtime configuration. Medical records are not readable here either.",
  },
];

const FOUNDATIONS = [
  {
    title: "FHIR R4",
    body: "Patient, Observation, DiagnosticReport, MedicationRequest and Bundle endpoints with LOINC codes and UCUM units.",
  },
  {
    title: "Encrypted at rest",
    body: "Lab files sealed with AES-256-GCM. Passwords use scrypt; sessions are signed HMAC cookies.",
  },
  {
    title: "Audited access",
    body: "Grants instead of global access: each clinician read is logged against the grant that allowed it.",
  },
  {
    title: "Hardened profile",
    body: "MFA enforced, secure cookies, demo sign-in off and token-gated metrics in one compose overlay.",
  },
];

export default async function Home() {
  const u = await getUser();
  if (u) redirect(await homeFor(u));

  return (
    <div className="landing">
      <header className="landing-nav">
        <BrandMark />
        <nav className="landing-links" aria-label="Landing">
          <a href="#loop">Daily loop</a>
          <a href="#roles">Roles</a>
          <a href="#record">The record</a>
        </nav>
        <Link className="btn btn--primary landing-nav-cta" href="/sign-in">
          Open the demo
        </Link>
      </header>

      <main>
        <section className="landing-hero" aria-labelledby="hero-heading">
          <div className="landing-hero-copy">
            <p className="eyebrow">Patient-recorded thyroid care</p>
            <h1 id="hero-heading">Your thyroid, recorded daily.</h1>
            <p className="landing-lede">
              A one-minute check-in, dose responses and lab results in one record. Share a visit summary or export FHIR R4
              with your clinician.
            </p>
            <div className="landing-actions">
              <Link className="btn btn--primary" href="/sign-in">
                Try the live demo
              </Link>
              <Link className="btn btn--secondary" href="/register">
                Create an account
              </Link>
            </div>
            <p className="landing-fine">Student prototype · synthetic demo data · not a medical device</p>
          </div>
          <div className="shot shot--browser landing-hero-shot">
            <div className="shot-bar" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <Image
              src="/landing/landing-thyroid-1440.png"
              alt="ThyroCare thyroid screen: the patient's today view with the current dose, latest TSH and a check-in button, beside an anatomical illustration."
              width={1440}
              height={900}
              preload
            />
          </div>
        </section>

        <section id="loop" className="landing-section" aria-labelledby="loop-heading">
          <div className="landing-loop">
            <div>
              <p className="eyebrow">The daily loop</p>
              <h2 id="loop-heading">One minute a day builds the record.</h2>
              <p className="landing-lede">Tap what changed, answer the dose, and the history writes itself.</p>
              <ol className="landing-steps">
                <li>
                  <span>
                    <b>Check in.</b> Symptoms with onset and context in three steps. Dangerous combinations stop the flow and
                    tell you to seek urgent care.
                  </span>
                </li>
                <li>
                  <span>
                    <b>Answer the dose.</b> Taken, delayed, skipped or missed in one tap, editable later behind a
                    confirmation.
                  </span>
                </li>
                <li>
                  <span>
                    <b>Keep the trail.</b> Journal entries, encrypted lab files and live wearable readings, ready for the next
                    appointment.
                  </span>
                </li>
              </ol>
            </div>
          </div>
        </section>

        <section id="roles" className="landing-section" aria-labelledby="roles-heading">
          <p className="eyebrow">Four roles, one record</p>
          <h2 id="roles-heading">Everyone sees exactly what they need.</h2>
          <div className="landing-roles">
            {ROLES.map((r) => (
              <article key={r.name} className="landing-role">
                <h3>{r.name}</h3>
                <p>{r.body}</p>
              </article>
            ))}
          </div>
          <p className="landing-inline-cta">
            <Link href="/sign-in">Try each role with the demo identities →</Link>
          </p>
        </section>

        <section id="record" className="landing-section" aria-labelledby="record-heading">
          <div className="landing-record">
            <div>
              <p className="eyebrow">The record</p>
              <h2 id="record-heading">Built to hand over, not to lock in.</h2>
              <p className="landing-lede">
                Readings stream in live, are readable as FHIR and are written to an audit trail the whole time.
              </p>
              <div className="landing-foundations">
                {FOUNDATIONS.map((f) => (
                  <div key={f.title} className="landing-foundation">
                    <h3>{f.title}</h3>
                    <p>{f.body}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="landing-close" aria-labelledby="close-heading">
          <h2 id="close-heading">See it with demo data.</h2>
          <p>Five demo identities, one click each: two patients, a clinician, a clinic administrator and a system administrator.</p>
          <Link className="btn btn--primary" href="/sign-in">
            Open the demo
          </Link>
        </section>
      </main>

      <footer className="landing-foot">
        <BrandMark />
        <p>ThyroCare · a student project · synthetic data only · not a medical device</p>
        <p className="landing-foot-links">
          <Link href="/sign-in">Sign in</Link>
          <Link href="/register">Create an account</Link>
        </p>
      </footer>
    </div>
  );
}
