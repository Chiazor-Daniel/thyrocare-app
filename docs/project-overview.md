# ThyroCare — project overview

> A daily thyroid record that a patient owns and can hand to a clinician for a
> fixed number of days. Student prototype, synthetic data, not a medical device.

## 1. The problem

People on thyroid medication (levothyroxine, methimazole) live with a slow,
boring, high-stakes loop: one tablet a day, symptoms that drift over weeks, a
blood test every few months, and a ten-minute appointment where they try to
remember all of it. The record that would answer the clinician's questions —
what was taken, what changed, what the labs said — usually does not exist, or
lives in three places: a paper diary, a lab PDF, and memory.

ThyroCare is an attempt at the smallest honest version of that record, plus the
one thing most patient apps avoid: a real, revocable connection between the
patient and a specific clinician.

## 2. What the product is

Two surfaces, one dataset:

- **The patient record.** A daily screen (dose, countdown, one tap to answer),
  a one-minute check-in, a journal of symptoms, imported lab results, and a
  printable one-page visit summary.
- **The care connection.** The patient decides who may open the record, what
  they may see, and for how long. Access is granted either directly or through
  a one-time code the patient hands over out of band. The clinician sees only
  patients who shared with them, and every opening is recorded.

The clinician never gets a database dump. They get a time-boxed, scoped,
read-mostly view of one patient, and the patient can end it at any moment.

## 3. The daily loop (patient)

1. Open the app. The next dose is on screen with a countdown; one tap answers
   taken / delayed / skipped / missed.
2. If symptoms changed, run the one-minute check-in: severity per symptom,
   optional note. It is saved to the journal.
3. Every few months, add a lab report: upload the image, confirm the extracted
   values (TSH, FT4, T3, with units and reference ranges).
4. Before an appointment, open **Prepare**: choose a period and what to include;
   the app produces a one-page summary with a content digest, printable or
   shareable.
5. Between appointments, the care team screen shows who can see the record, what
   they can see, when access ends, what they said, and whether they opened it.

## 4. The care loop (both sides)

The connection is a grant with a scope and an expiry. It can be created three
ways:

| Direction | Who starts | How | Scope |
|---|---|---|---|
| Patient → clinician | patient | one-time code, or pick a verified clinician | summary + labs / files / medication amendment |
| Clinician → patient | clinician | one-time code handed to the patient | summary + labs / files, never medication |
| Direct | patient | verified-clinician list | same as the first row |

Sequence for the code path:

1. Patient creates a code (6 characters, shown once, stored only as a SHA-256
   hash, valid 48 h, single use) with a scope and a duration (1–90 days).
2. Patient gives the code to the clinician by any channel they already trust.
3. Clinician claims it. The app checks the clinician is active, verified and
   attached to a clinic, then writes the grant and consumes the code.
4. Both sides get a notice. The patient sees the clinician appear in the care
   team; the clinician sees the patient under "Shared with you".
5. Clinician opens the record. The patient sees "last opened" and a notice.
6. Clinician writes a note to the patient; the patient reads it on the care
   screen and replies; each side sees a read receipt.
7. The patient renews or ends access. Ending it closes the clinician's view
   immediately, including an open record.

A clinician without `verification_status = 'verified'` cannot open a record even
if a stale grant exists, and never appears in the patient's list. A clinic
administrator records the registration number; an optional registry endpoint can
verify it automatically.

## 5. Roles

| Role | Sees | Cannot see |
|---|---|---|
| Patient | own record, own care team, messages, labs, summary | anyone else's record |
| Clinician | only patients with an active grant, within scope | other patients, admin data, unshared records |
| Clinic administrator | staff list, clinic settings, invitations, verification | any patient record |
| System administrator | accounts, configuration, operational flags | any patient record |

## 6. Feature inventory

**Record**
- medication schedule with timezone-aware next dose and quiet hours
- one-tap dose response, adherence computed only from explicit answers
- symptom check-in (severity per symptom, note, red-flag levels)
- journal with filters and trends
- lab import: upload, extract, confirm, version; original file kept with SHA-256
- printable visit summary with period/scope selection and a reproducible digest
- visits: schedule, patient note, post-visit clinician note

**Care connection**
- one-time codes both directions, hashed at rest, single use, 48 h
- grants with scope (`summary`, `labs`, `original_files`, `amend`), role
  (primary / specialist / other), expiry 1–90 days, renewal, revocation
- "who has looked" ledger, one row per grant per day, with a notice to the patient
- two-way messages with read receipts, never sending message text in a notice
- durable in-app notifications, email when configured, honest "in-app only" when not

**Trust & operations**
- clinician verification: clinic attestation or a registry endpoint, recorded
  with a reference
- audit log for every read and every grant change
- FHIR R4 read API (`Patient`, `Observation`, `MedicationRequest`, `Bundle`) with
  per-request authorisation and audit
- sensor ingest endpoint; each reading is an immutable FHIR Observation
- health, metrics and a scheduler for reminders and expiry notices
- rate limits stored in the database, session versioning, MFA (TOTP), scrypt
  password hashing, encrypted uploads, CSRF-safe server actions

## 7. Architecture

- **Next.js 16** App Router, React 19, server components and server actions.
- **SQLite** through Node's built-in `node:sqlite`, one process, WAL mode,
  `BEGIN IMMEDIATE` transactions for multi-step writes (grant + code + notice).
- **No required external service.** Email, registry verification and metrics are
  optional adapters; without them the product still works and says so.
- **Live updates** over Server-Sent Events, with a polling fallback for proxies
  that buffer streams (Cloudflare tunnels do).
- **Files** stored on disk, AES-encrypted with a key from the environment.

Data model, roughly: `users`, `patient_profiles`, `clinician_profiles`,
`medications`, `medication_schedules`, `dose_events`, `symptom_entries`,
`symptom_items`, `lab_reports`, `lab_results`, `lab_files`, `share_grants`,
`share_invites`, `grant_views`, `patient_messages`, `notifications`,
`appointments`, `clinician_notes`, `audit_events`, `rate_limits`, `live_events`.

## 8. Security and privacy posture

- Access is checked on every screen, every API call and every file download —
  not only when a link is rendered.
- Grants are time-boxed and revocable; revocation takes effect on the next
  request, including an already-open record.
- Invite codes are stored hashed, shown once, expire in 48 h and are single use.
- Passwords: scrypt with per-user salt. Sessions: signed, versioned cookies;
  changing a password invalidates other devices.
- Uploads: encrypted at rest, served only through an authorised route.
- Notices never contain clinical text; the patient opens the app to read it.
- Audit trail for reads and grant changes.
- Threat model and known gaps: `docs/threat-model.md`.

## 9. What is real and what is not

**Real:** the access model, the code handshake, scope enforcement, expiry and
revocation, the audit trail, the lab import and confirmation flow, the FHIR
read API, the scheduler, the notification delivery pipeline, the tests.

**Synthetic:** every person, medication, symptom, lab value and message. The
extractor uses a fixed demo fixture rather than OCR. The registry check is a
stub unless `CLINICIAN_VERIFY_URL` is configured.

**Not production:** no HIPAA/NDPR certification, no penetration test, no
multi-node deployment, no independent clinical validation. Do not put real
patient data in it.

## 10. How to evaluate it

**A clinician or hospital reviewer (10 minutes)**

1. Open the link. Choose **Grace Adeyemi** on the sign-in page (a one-click
   demo card; no password needed).
2. Open **Care** in the bottom navigation, then **Access**. Read who can open
   the record, what they can see and when access ends. Use the **Messages** tab
   for the conversation and **Updates** for access/view notices.
3. Reply to the clinician's note in **Messages**.
4. Sign out. Sign in as **Dr Adaeze Nwosu**.
5. Open Grace from **Worklist**. Check the tabs: Overview, Check-ins, Labs,
   Medication, Messages, Visits and Private notes; use the header for renewal.
6. Optional: patient **Prepare** → **Visits** → the printable one-page summary.

Questions worth asking: is the scope the right one? is the expiry the right
length? does the clinician see enough to be useful, and no more?

**An engineer**

- `docs/architecture.md`, `docs/care-loop.md`, `docs/threat-model.md`
- `lib/access.ts` — the single place that decides whether a request may read a
  patient
- `lib/care.ts` — invites, grants, messages, views
- `lib/db.ts` — schema, migrations and the demo seed
- `npm run check` — typegen, typecheck, lint, 147 tests with coverage
- `npm run build`

## 11. Honest limits

- Single process, single SQLite file: correct for a demo, not for a hospital.
- Email needs a provider and a verified sending domain; otherwise notices are
  in-app and labelled as such.
- Registry verification is only as good as the endpoint behind it.
- The demo dataset carries dates; a demo boot renews an expired seeded grant,
  but a heavily used demo database should be reset (`npm run demo:reset`).
- The clinician experience is read-mostly by design; it is not an EHR.
- The interface has been reviewed screen by screen, but not by clinicians.

## 12. Running it locally

```sh
cp .env.example .env.local   # SESSION_SECRET and UPLOAD_KEY are self-generated
npm install
npm run dev                  # http://localhost:3000
```

Demo accounts (`DEMO_PASSWORD`, default `thyrocare-demo`):

| Account | Role |
|---|---|
| `amara@demo.local` | patient, daily record |
| `grace@demo.local` | patient, has shared a record |
| `adaeze@demo.local` | clinician, verified (MDCN-0000) |
| `admin@demo.local` | clinic administrator |
| `ops@demo.local` | system administrator |

`npm run demo:reset` moves the database to `data/backups/<time>/` so the next
boot seeds a clean demo with today's dates. It refuses when the database holds
non-demo accounts unless `--yes` is passed.

## 13. Deployment note

The app needs a persistent filesystem (SQLite file plus uploads), so it runs on
a normal Node host, not on Cloudflare Workers or Pages. The public demo link is
a **Cloudflare quick tunnel** to the machine running the app: it is live while
that machine and tunnel run, and the URL changes when the tunnel restarts. A
Workers port would mean moving the data layer to D1 and uploads to R2 — a real
port, not a config change.
