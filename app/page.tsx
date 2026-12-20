import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import BrandMark from "@/components/BrandMark";
import { getUser, homeFor } from "@/lib/session";
import { env } from "@/lib/env";

export const metadata: Metadata = {
  title: "ThyroCare: a daily thyroid record you control",
  description:
    "Log a one-minute check-in and your dose, keep lab results with their original files, and share a summary with your clinician for as long as you choose.",
};

const STEPS = [
  {
    title: "Check in",
    body: "Pick what changed, rate how strong it is, add a line in your own words. Chest pain, fainting or severe breathlessness stop the flow and tell you to get help.",
  },
  {
    title: "Build the journal",
    body: "Every check-in lands in a dated journal in your words. Dose answers (taken, delayed, skipped, missed) sit beside it, and an unanswered dose is never counted as a miss.",
  },
  {
    title: "Confirm your labs",
    body: "Upload a lab report, confirm each value, correct it later as a new version. The original file stays encrypted and is never rewritten.",
  },
];


const CLINIC_STEPS = [
  { title: "The clinic is set up", body: "A ThyroCare system administrator creates the clinic and its administrator account." },
  { title: "Clinicians are invited and verified", body: "The clinic administrator invites each clinician and records their registration number. Patients can only choose verified clinicians." },
  { title: "Patients connect", body: "A patient picks the clinician from a list, or sends a one-time code that the clinician claims. Either side can start it." },
  { title: "Care runs on the record", body: "The clinician sees only patients who shared, inside the dates and scope set. Every read is logged and the patient can see when it was opened." },
];

const CLINIC_GETS = [
  "A review queue that flags patients with new check-ins, doses or labs since you last looked",
  "Adherence from explicit answers only, plus symptom filters and labs with units and ranges",
  "Messages to the patient and renewal requests when access is about to end",
  "A standard FHIR R4 export and a printable one-page visit summary",
];

const ROLES = [
  { name: "You, the patient", body: "Choose who sees what and for how long. Invite with a code, renew, or end access at any time." },
  { name: "Your clinician", body: "Opens only patients who shared with them, inside the scope and dates you set. Every read is logged." },
  { name: "Clinic administrator", body: "Invites and suspends the clinic's clinicians. Never sees health data." },
  { name: "System administrator", body: "Runs accounts and configuration. Medical records are not readable here either." },
];

const TRUST = [
  { title: "Take it with you", body: "Export the whole record as FHIR R4, the standard other health systems read, or print a one-page visit summary." },
  { title: "Files stay sealed", body: "Lab files are encrypted at rest with AES-256-GCM. Passwords are hashed with scrypt and sessions are signed." },
  { title: "Every read is logged", body: "Clinicians get a grant, not global access. Each read is recorded against the grant that allowed it." },
  { title: "Strict when you deploy it", body: "A hardened profile turns on enforced MFA, secure cookies and token-gated metrics, and switches demo sign-in off." },
];

const FAQ = [
  {
    q: "Is ThyroCare a medical device?",
    a: "No. It is a student prototype. It records what you report and does not diagnose, advise on doses or verify prescriptions.",
  },
  {
    q: "Whose data is in it?",
    a: "Only what you or your clinic enter. Nothing is pre-filled, and nobody sees your record until you share it.",
  },
  {
    q: "What happens if I report something serious?",
    a: "Chest pain, fainting, severe breathlessness and the warning signs for antithyroid medicine show a get-help-now card before you can save. ThyroCare stores the flag but does not contact anyone for you.",
  },
  {
    q: "Who can see my record?",
    a: "Only a clinician you pick, for the parts you tick (summary, lab results, original files, medication changes) until the date you set. Administrators cannot read health data.",
  },
  {
    q: "Can I take my data elsewhere?",
    a: "Yes. Records has an export in FHIR R4 JSON, and Prepare for your visit makes a printable summary with a content digest.",
  },
  {
    q: "Does it cost anything?",
    a: "There is no paid plan. It is a prototype you can try today.",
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
          <a href="#how">How it works</a>
          <a href="#sharing">Sharing</a>
          <a href="#clinics">For clinics</a>
          <a href="#trust">Trust</a>
          <a href="#faq">FAQ</a>
        </nav>
        <Link className="btn btn--primary landing-nav-cta" href={env.demoMode ? "/sign-in?demo=1" : "/sign-in"}>
          Sign in
        </Link>
      </header>

      <main>
        <section className="landing-hero" aria-labelledby="hero-heading">
          <div className="landing-hero-copy">
            <p className="eyebrow">For people on thyroid medication</p>
            <h1 id="hero-heading">Your thyroid, recorded daily.</h1>
            <p className="landing-lede">
              A one-minute check-in, a one-tap dose answer and your lab results, kept in one record you can hand to your
              clinician at the next appointment.
            </p>
            <div className="landing-actions">
              {env.demoMode ? (
                <>
                  <Link className="btn btn--primary" href="/sign-in?demo=1">
                    Explore ThyroCare
                  </Link>
                  <Link className="btn btn--secondary" href="/register">
                    Create an account
                  </Link>
                </>
              ) : (
                <>
                  <Link className="btn btn--primary" href="/register">
                    Create an account
                  </Link>
                  <Link className="btn btn--secondary" href="/sign-in">
                    Sign in
                  </Link>
                </>
              )}
            </div>
            <p className="landing-fine">Not a medical device · you choose who sees your record</p>
          </div>
          <div className="landing-phones">
            <figure className="phone phone--a">
              <Image
                src="/landing/app-thyroid-home-20261218.webp"
                alt="The Thyroid home screen: luminous neck illustration with highlighted thyroid gland, today's levothyroxine dose with Taken, Delayed, Skipped and Missed buttons, a Start check-in action, and Messages and Prepare visit shortcuts."
                width={780}
                height={1688}
                sizes="(max-width: 959px) 70vw, 300px"
                preload
              />
            </figure>
            <figure className="phone phone--b" aria-hidden="true">
              <Image src="/landing/app-checkin-dark-20261218.webp" alt="" width={780} height={1688} sizes="250px" />
            </figure>
          </div>
        </section>

        <section id="how" className="landing-section" aria-labelledby="how-heading">
          <p className="eyebrow">How it works</p>
          <h2 id="how-heading">One minute a day builds the record.</h2>
          <ol className="landing-how">
            {STEPS.map((s, i) => (
              <li key={s.title} className="how-card">
                <span className="how-num">0{i + 1}</span>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="sharing" className="landing-section" aria-labelledby="sharing-heading">
          <div className="landing-split">
            <div>
              <p className="eyebrow">Sharing</p>
              <h2 id="sharing-heading">Your clinician sees what you decide.</h2>
              <p className="landing-lede">
                Hand your clinician a one-time code, or grant directly. You set what they see and when access ends. They
                claim it, you see when they open it, and you can end it at any time.
              </p>
              <ul className="landing-roles">
                {ROLES.map((r) => (
                  <li key={r.name}>
                    <h3>{r.name}</h3>
                    <p>{r.body}</p>
                  </li>
                ))}
              </ul>
            </div>
            <figure className="phone phone--share">
              <Image
                src="/landing/app-shared-access-20261218.webp"
                alt="The Shared access screen: Access, Messages and Updates tabs, an active clinician grant showing scope and expiry, and controls to renew or end access."
                width={780}
                height={1688}
                sizes="(max-width: 959px) 70vw, 320px"
              />
            </figure>
          </div>
        </section>

        <section id="clinics" className="landing-section" aria-labelledby="clinics-heading">
          <p className="eyebrow">For clinics and hospitals</p>
          <h2 id="clinics-heading">A patient record you are invited into.</h2>
          <p className="landing-lede">
            Clinics do not collect patient data and patients do not hand over accounts. The record stays with the patient and opens to your
            clinicians, for as long as the patient chooses.
          </p>
          <ol className="clinic-flow">
            {CLINIC_STEPS.map((c, i) => (
              <li key={c.title}>
                <span className="how-num">0{i + 1}</span>
                <h3>{c.title}</h3>
                <p>{c.body}</p>
              </li>
            ))}
          </ol>
          <div className="clinic-gets">
            <h3>What a clinic gets</h3>
            <ul>
              {CLINIC_GETS.map((g) => (
                <li key={g}>{g}</li>
              ))}
            </ul>
            <div className="landing-actions">
              <Link className="btn btn--primary" href="/request-access">
                Request clinic access
              </Link>
              <Link className="btn btn--secondary" href={env.demoMode ? "/sign-in?demo=1" : "/sign-in"}>
                {env.demoMode ? "Clinic staff sign in" : "Clinic staff sign in"}
              </Link>
            </div>
          </div>
        </section>

        <section id="trust" className="landing-section" aria-labelledby="trust-heading">
          <p className="eyebrow">Trust</p>
          <h2 id="trust-heading">Built to hand over, not to lock in.</h2>
          <div className="landing-foundations">
            {TRUST.map((f) => (
              <div key={f.title} className="landing-foundation">
                <h3>{f.title}</h3>
                <p>{f.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="faq" className="landing-section landing-section--narrow" aria-labelledby="faq-heading">
          <p className="eyebrow">Questions</p>
          <h2 id="faq-heading">Straight answers.</h2>
          <div className="faq">
            {FAQ.map((f) => (
              <details key={f.q}>
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="landing-close" aria-labelledby="close-heading">
          {env.demoMode ? (
            <>
              <h2 id="close-heading">See how it works.</h2>
              <p>One click each for two patients, a clinician, a clinic administrator and a system administrator.</p>
              <Link className="btn btn--primary" href="/sign-in?demo=1">
                Explore ThyroCare
              </Link>
            </>
          ) : (
            <>
              <h2 id="close-heading">Start your record today.</h2>
              <p>Create an account in a minute. You decide who ever sees it.</p>
              <Link className="btn btn--primary" href="/register">
                Create an account
              </Link>
            </>
          )}
        </section>
      </main>

      <footer className="landing-foot">
        <BrandMark />
        <p>ThyroCare · not a medical device</p>
        <p className="landing-foot-links">
          <Link href="/sign-in">Sign in</Link>
          <Link href="/register">Create an account</Link>
        </p>
      </footer>
    </div>
  );
}
