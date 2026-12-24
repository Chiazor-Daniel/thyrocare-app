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
  { title: "Check in", body: "Say how you feel or tap it from a list. Chest pain, fainting or trouble breathing bring up emergency advice straight away." },
  { title: "Answer your dose", body: "One tap when you take it. A dose you did not answer is shown as exactly that, never as a missed one." },
  { title: "Add your labs", body: "Upload the report and check each value. The original file is stored encrypted and never changed." },
];


const CLINIC_STEPS = [
  { title: "We set up your clinic", body: "You get one administrator account." },
  { title: "You invite your clinicians", body: "Your administrator checks their registration. Patients can only choose verified clinicians." },
  { title: "Patients connect", body: "They pick a clinician by name or exchange a one-time code." },
];

const CLINIC_GETS = [
  "A patient list that puts warning signs and new results first",
  "Labs, symptoms and doses on one timeline",
  "Messages, visit notes and private notes",
  "Export in FHIR R4, the format hospital systems read",
];

const ROLES = [
  { name: "You choose the person", body: "By name, or with a one-time code." },
  { name: "You choose what they see", body: "Check-ins and doses, lab results, the original files, or permission to change the medication schedule." },
  { name: "You choose how long", body: "Access ends on your date, or the moment you end it. You can see when they last opened your record." },
];

const TRUST = [
  { title: "Take it with you", body: "Download everything as FHIR R4, or a one-page PDF for a visit." },
  { title: "Files stay sealed", body: "Lab reports are encrypted with AES-256-GCM before they are stored." },
  { title: "Every opening is logged", body: "Each time a clinician reads your record, it is written down." },
  { title: "Administrators see no health data", body: "They manage accounts and clinics. Medical records are closed to them." },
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
    a: "Chest pain, fainting, severe breathlessness and the warning signs for antithyroid medicine show emergency advice as soon as you report them. ThyroCare does not contact anyone for you.",
  },
  {
    q: "Who can see my record?",
    a: "Only a clinician you pick, for the parts you turn on, until the date you set. Administrators cannot read health data.",
  },
  {
    q: "Can I take my data elsewhere?",
    a: "Yes. Records has an export in FHIR R4, and Visits makes a one-page summary you can print or save as a PDF.",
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
            <p className="landing-fine">Not a medical device. You choose who sees your record.</p>
          </div>
          <div className="landing-phones">
            <figure className="phone phone--a">
              <Image
                src="/landing/app-home-20261224.webp"
                alt="The home screen: an illuminated thyroid gland, today's levothyroxine dose with a Mark as taken button, and a Start check-in button."
                width={780}
                height={1688}
                sizes="(max-width: 959px) 70vw, 300px"
                preload
              />
            </figure>
            <figure className="phone phone--b" aria-hidden="true">
              <Image src="/landing/app-timeline-20261224.webp" alt="" width={780} height={1688} sizes="250px" />
            </figure>
          </div>
        </section>

        <section id="how" className="landing-section" aria-labelledby="how-heading">
          <p className="eyebrow">How it works</p>
          <h2 id="how-heading">One minute a day.</h2>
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
                src="/landing/app-sharing-20261224.webp"
                alt="The Sharing screen: one clinician, what they can see, until when, and buttons to message, extend or end access."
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
            The record stays with the patient. It opens to your clinicians for as long as the patient decides.
          </p>
          <figure className="landing-wide">
            <Image
              src="/landing/app-clinician-20261224.webp"
              alt="A clinician looking at a shared record: the TSH trend rising towards the lab range, and all results by date in one table."
              width={1600}
              height={1125}
              sizes="(max-width: 1100px) 100vw, 1040px"
            />
          </figure>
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
                Clinic staff sign in
              </Link>
            </div>
          </div>
        </section>

        <section id="trust" className="landing-section" aria-labelledby="trust-heading">
          <p className="eyebrow">Trust</p>
          <h2 id="trust-heading">Your data stays yours.</h2>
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
        <p>ThyroCare is not a medical device.</p>
        <p className="landing-foot-links">
          <Link href="/sign-in">Sign in</Link>
          <Link href="/register">Create an account</Link>
        </p>
      </footer>
    </div>
  );
}
