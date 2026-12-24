# ThyroCare

A patient-held thyroid record for people on levothyroxine or antithyroid medicine, and the
clinician view they choose to share it with. Mobile-first web app built to the
*ThyroCare Web Application Developer Specification* (v1.0).

> **Prototype, not a medical device.** It records what patients report. It does not diagnose,
> prescribe, or monitor anyone in real time, and it is not an emergency service. All demo
> names, medicines, symptoms and lab values are synthetic.

## What it does

| Area | Highlights |
|---|---|
| **Check-in** | Pick symptoms (with *None of these* and *Other*), severity, onset, duration, trend and context. Or **speak**: record, see your words appear live, then confirm everything on one screen and save. Urgent and emergency red flags interrupt with a "get help now" card. |
| **Medication** | Clinician-prescribed schedule with versioned changes, dose answers (taken / delayed / skipped / missed), next-dose countdown, and a reminder that rings while the app is open and can be snoozed or turned off. No answer is never counted as missed. |
| **Timeline** | Lab values, symptoms and doses on one time axis, so a change in one can be read against the others. Pointer, touch and arrow keys all work. |
| **Labs** | Upload a PDF or photo (encrypted at rest), enter TSH / FT4 / T3, confirm each value, correct as a new version. One chart per test with the lab's reference range. |
| **Visit summary** | Printable page and a **downloadable PDF** with symptoms, dose answers, labs, a generated-on time and a "not a diagnosis" line. |
| **Sharing** | Patient-controlled grants: choose a clinician or exchange a one-time code, pick the scope and expiry, revoke any time. A "who looked" ledger for the patient. |
| **Clinician** | Sees only patients who shared with them. What is new since the last review, symptom filters, new and worsening flags, a dose calendar, private notes, "mark reviewed", two-way messages. |
| **Admin roles** | Clinic administrator (staff, verification, settings) and system administrator (clinics, requests, configuration). Neither can open patient health records. |
| **AI helper** | Plain-language lab explainer and visit summary. Blocks dose, stop-medicine and diagnosis wording, sends no name or notes, and is labelled *AI-written*. |
| **Standards** | Read-only FHIR R4 subset (Patient, Observation, DiagnosticReport, MedicationRequest, MedicationAdministration, Bundle), OpenAPI contract, audit log of every read and write. |
| **Languages** | English, with German-ready text resources and a language setting. |

## Quick start

Requires Node 22.22 (see `.nvmrc`). The database is the built-in `node:sqlite`; nothing else to install.

```sh
cp .env.example .env.local
npm install            # also installs the pre-commit check
npm run dev            # http://localhost:3000
```

Sign in with a one-click demo card on `/sign-in`:

| Account | Role |
|---|---|
| `emma@demo.local` | Patient with doses, check-ins and labs |
| `grace@demo.local` | Patient who has shared a record |
| `james@demo.local` | Clinician, Berlin Endocrine Clinic |
| `admin@demo.local` | Clinic administrator |
| `ops@demo.local` | System administrator |

Demo password is `DEMO_PASSWORD` (default `thyrocare-demo`). To start the demo over with fresh dates:
`npm run demo:reset` (moves the old database aside, never deletes it).

### Start a real, empty install

```sh
DEMO_MODE=0 NODE_ENV=production \
SESSION_SECRET=<32+ chars> UPLOAD_KEY=<32 bytes, base64> \
APP_BASE_URL=https://your.domain COOKIE_SECURE=1 MFA_ENFORCED=1 \
BOOTSTRAP_ADMIN_EMAIL=you@example.com BOOTSTRAP_ADMIN_NAME="Your Name" \
npm start
```

No demo people exist. The first boot creates the system administrator and writes a one-time setup
link to the server log. Then: the system administrator adds a clinic and its administrator, the clinic
administrator invites and verifies clinicians, and patients register at `/register` and share with a
verified clinician.

## Configuration

Everything is an environment variable, validated at boot (`lib/env.ts`). See `.env.example`.

| Variable | Purpose |
|---|---|
| `SESSION_SECRET`, `UPLOAD_KEY` | Required in production. Sign sessions and encrypt lab files. |
| `DATA_DIR` | Where the SQLite file and uploads live (a persistent disk in production). |
| `APP_BASE_URL`, `COOKIE_SECURE` | Public address and secure cookies. |
| `DEMO_MODE` | `1` shows the synthetic demo accounts; `0` is a clean install. |
| `MFA_ENFORCED` | `1` requires an authenticator code for clinicians and administrators. |
| `DEEPGRAM_API_KEY` | Turns on voice check-in. Audio is sent to Deepgram and never stored. |
| `OLLAMA_URL`, `AI_MODEL`, `OLLAMA_API_KEY`, `AI_ENABLED` | The AI helper. Local daemon by default; for a host without Ollama use `OLLAMA_URL=https://ollama.com`, `AI_MODEL=deepseek-v4.1-flash` and an API key. It hides itself if unreachable. |
| `RESEND_API_KEY`, `NOTIFY_WEBHOOK_URL` | Optional outbound notices. Otherwise notices stay in the app. |

## Deploy

**Render (one click).** `render.yaml` describes a Docker web service in the Frankfurt region with a
persistent disk at `/data` for the database and uploads. In Render choose *New, Blueprint*, pick this
repository, and paste `DEEPGRAM_API_KEY` and `OLLAMA_API_KEY` when asked. `SESSION_SECRET` and `UPLOAD_KEY` are generated for
you. A persistent disk needs a paid plan, because free instances lose their data on restart.

**Docker.**

```sh
SESSION_SECRET=$(openssl rand -base64 32) UPLOAD_KEY=$(openssl rand -base64 32) \
docker compose up --build -d     # app on :3000, data on a named volume
```

`docker compose --profile monitoring up` adds Prometheus and Grafana. Health check: `/api/health`.

## Scripts

```sh
npm run dev         # development server
npm run build       # production build
npm start           # serve the build
npm run check       # typegen, typecheck, lint, tests with coverage
npm test            # tests only
npm run demo:reset  # fresh demo database
npm run demo:totp   # current authenticator code for the demo clinician
```

A pre-commit hook (`.githooks/`) runs typecheck, lint and the tests. CI (`.github/workflows/ci.yml`) runs
the full check and a Docker build.

## How it is built

| Layer | Choice |
|---|---|
| App | Next.js 16 (App Router), React 19, TypeScript strict |
| Data | SQLite (`node:sqlite`, WAL), parameterised SQL |
| Auth | Signed session cookie, scrypt passwords, TOTP MFA, session versioning |
| Validation | zod at every action and API boundary |
| Files | AES-256-GCM encrypted lab uploads, served through an access check |
| Charts | d3 (trend charts, live sparkline) |
| Real time | Server-sent events with a durable event tail and polling fallback |
| Observability | pino JSON logs with redaction, Prometheus metrics, `/status`, request ids |
| Resilience | Rate limits, retries with backoff, circuit breaker, non-blocking alerts |
| Tests | Vitest: unit, integration, property and fuzz tests (200 tests) |

Every page and action re-checks identity and grant scope; `proxy.ts` only adds request ids and
security headers.

```
app/          routes, server actions, API handlers
components/   UI building blocks (icons, charts, check-in, voice, reminders)
lib/          domain logic: access, rules, schedule, FHIR, AI, voice, report, i18n
tests/        unit, integration, property and fuzz tests
docs/         architecture, FHIR, threat model, runbook, rubric, design notes
```

## Documentation

- [`docs/architecture.md`](docs/architecture.md): context, request path, ER diagram
- [`docs/openapi.yaml`](docs/openapi.yaml): OpenAPI 3.1 contract for `/api/*`
- [`docs/fhir.md`](docs/fhir.md): endpoints, scopes, mapping, limits
- [`docs/threat-model.md`](docs/threat-model.md): assets, STRIDE, residual risks
- [`docs/runbook.md`](docs/runbook.md): environment, backup, restore, key rotation
- [`docs/care-loop.md`](docs/care-loop.md): the clinician-patient connection in detail
- [`docs/rubric.md`](docs/rubric.md): requirement, code, test and command for each claim
- [`docs/test-report.md`](docs/test-report.md): results and manual checks
- [`docs/design/`](docs/design): design system, UX review, screenshots

## Known limitations

- **SQLite is one file.** The specification recommends PostgreSQL for production. This build uses SQLite
  on a persistent disk, which suits a single-instance pilot. Moving to Postgres is the next release.
- **Not a medical device.** No OCR (lab values are typed and confirmed), no prescribing, no push
  notifications; reminders and notices live in the app, with optional email or webhook.
- **AI and voice use outside services** (Ollama model, Deepgram). Use synthetic data until a data-protection
  review is done, as the specification requires.
- FHIR is a structural subset, not HL7-validator certified. The content security policy is report-only.
- Password recovery email needs `RESEND_API_KEY` or `RESET_WEBHOOK_URL`; MFA recovery codes are not built.
- Only the check-in screens are translated into German so far.
