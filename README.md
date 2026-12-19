# ThyroCare

A patient-held thyroid record for people on levothyroxine or antithyroid
medication, and the clinician view they explicitly share it with. Mobile-first
web app: 3D-feel thyroid scene, daily dose and check-in, lab upload with
confirmation, printable visit summary, FHIR export, and an audited sharing
model.

All names, medicines, symptoms and lab values in the demo are made up. This is
a student prototype, **not a medical device**.

## Run it

```sh
cp .env.example .env.local
npm install
npm run dev            # http://localhost:3000
```

The demo dataset carries dates: a seven-day grant, a visit three days out,
message timestamps. A demo boot renews an expired grant, but a database that has
been clicked through for weeks carries old grants and test visits. To start from
a clean demo, stop the server and run:

```sh
npm run demo:reset     # moves the old database to data/backups/<time>/
npm run dev            # seeds a fresh one with today's dates
```

The reset refuses to run when the file holds real (non-demo) accounts unless you
pass `-- --yes`, and it never deletes: the previous database is moved aside.

## Starting a real install (no demo data)

```sh
DEMO_MODE=0 \
NODE_ENV=production SESSION_SECRET=<32+ chars> UPLOAD_KEY=<32 bytes base64> \
APP_BASE_URL=https://your.domain COOKIE_SECURE=1 MFA_ENFORCED=1 \
BOOTSTRAP_ADMIN_EMAIL=you@yourcompany.com BOOTSTRAP_ADMIN_NAME="Your Name" \
npm start
```

A real install starts empty: no demo people, clinic or data. With `BOOTSTRAP_ADMIN_EMAIL` set, the first
start creates that system administrator without a password and writes a one-time setup link (valid 24 h)
to the server log. Open it, choose a password, sign in, then follow the prompt on the admin page:

1. System administrator adds the clinic or hospital, then creates its clinic administrator.
2. The clinic administrator invites clinicians and records their registration numbers (verification).
3. Patients register at `/register` and share with a verified clinician by choice or one-time code.

Clinics that want access use `/request-access`; requests appear under System administration, Requests.
Without `RESEND_API_KEY` or `RESET_WEBHOOK_URL` no email is sent. Administrators are shown a one-time
link to hand over themselves, and reset links are never shown on screen to the public.

Sign in with a one-click demo card on `/sign-in`:

| Account | Role |
|---|---|
| `amara@demo.local` | Patient, daily doses and check-ins |
| `grace@demo.local` | Patient, has shared a record |
| `adaeze@demo.local` | Clinician, Lagos Endocrine Clinic |
| `admin@demo.local` | Clinic administrator, staff and clinic settings |
| `ops@demo.local` | System administrator, read-only operations |

Patients grant record access; a clinician sees only patients who shared with
them. Administrators have no default access to patient health data: the clinic
administrator manages staff and settings, the system administrator sees
aggregate counts and configuration only.

Password: `DEMO_PASSWORD` (default `thyrocare-demo`). MFA is off locally by
default; to exercise it set `DEMO_MFA_SECRET` and `MFA_ENFORCED=1`, then run
`npm run demo:totp`.

Requires Node 22.22.2 (`.nvmrc`). SQLite is the built-in `node:sqlite` module —
no external database.

## What it does

- **Thyroid screen** — the whole gland is visible at phone and desktop sizes,
  with today's dose, next-dose countdown, latest TSH and a check-in action.
- **Check-in** — three steps: symptoms (including "None of these" and
  "Other"), onset/duration/trend/context, review. Emergency and
  antithyroid-related red flags interrupt with a "get help now" card and are
  stored on the entry.
- **Labs** — upload a photo or PDF (10 MB limit), confirm the values, correct
  them as a new version. The bundled extractor is a clearly labelled synthetic
  demo, not OCR. Originals are encrypted at rest and never rewritten.
- **Sensors** — a wearable gateway posts heart rate to
  `/api/sensor/readings`; the Vitals tab shows the latest value and a live d3
  sparkline, updated over SSE, and every reading is exported as a FHIR
  `Observation` (LOINC 8867-4). The bundled demo source is
  `scripts/sensor-sim.mjs`; any gateway that can POST to the endpoint with the
  ingest key works the same way. No physical device is bundled.
- **Records** — dose log, lab results, trends (d3 chart plus table), care
  history filtered by event type and date range, FHIR bundle download, and a
  safety card.
- **Prepare for a visit** — printable summary for a 30/90/365-day window with
  symptoms, dose answers, labs, the medication schedule, a generated
  timestamp, a "not a diagnosis" line, and a deterministic content digest;
  shareable with a clinician for a fixed period and scope.
- **Clinician view** — only verified clinicians with an active grant, review
  queue, symptom filters, new/worsening flags, adherence ring, private notes,
  and "mark reviewed".
- **Care connection** — a one-time code in either direction (clinician→patient
  or patient→clinician), verified clinician identity (clinic attestation or a
  registry adapter), an in-app notification log delivered through Resend email
  or a webhook, a patient-visible "who has looked" ledger, two-way messages with
  read receipts, care-team roles, visit scheduling with a post-visit note,
  scheduler-driven expiry/visit reminders (in-process or `/api/cron/tick`),
  renewal requests, and an explicit end-of-access receipt. See
  [`docs/care-loop.md`](docs/care-loop.md).
- **Real-time** — SSE pushes dose, check-in, lab, access, message and appointment
  events. Every frame is also written to `live_events`, so the route can tail a
  cursor across a restart or a second process; the client falls back to polling
  when the stream is unavailable.

## Scripts

```sh
npm run dev        # development server
npm run build      # production build
npm start          # serve the build (plain Node host)
npm run check      # typegen, typecheck, lint, tests with coverage
npm run test       # tests only
npm run demo:totp  # current TOTP code for the demo clinician
```

## Architecture

| Area | Implementation |
|---|---|
| Framework | Next.js 16 App Router, React 19, TypeScript strict |
| Data | SQLite via `node:sqlite`, WAL, parameterised SQL, `lib/db.ts` |
| Auth | Signed HMAC session cookie, scrypt passwords, TOTP MFA, session versioning |
| Validation | zod at every action and API boundary (`lib/validation.ts`) |
| Lab files | AES-256-GCM (`TCENC1`), streamed through an authorization check |
| Sharing | One-time invitation codes, verified clinician identity, time-limited grants with `summary` / `labs` / `original_files` / `amend` scopes |
| API | Read-only FHIR R4 subset under `/api/fhir/*`; gateway ingest at `POST /api/sensor/readings` |
| Notifications | Durable `notifications` rows; Resend email, `NOTIFY_WEBHOOK_URL`, or in-app only |
| Scheduling | `lib/scheduler.ts` interval (`SCHEDULER_ENABLED=1`) + authenticated `GET/POST /api/cron/tick` |
| Limits and live events | Fixed-window limits in SQLite (`rate_limits`) and a durable `live_events` tail for SSE across processes |
| Real-time | Durable `live_events` tail + in-process listener; SSE route, per-user scope |
| Observability | pino JSON logs with redaction, Prometheus text metrics incl. §12 product gauges, `/status`, `/api/health` |
| Resilience | Rate limits, retries with jitter, circuit breaker, non-blocking alert webhook |
| Deployment | Multi-stage Docker image, compose with a data volume, optional Prometheus/Grafana |

Request flow: `proxy.ts` adds a request id, an access log line and security
headers (never auth), pages and actions re-check identity and grant scope on
every call, and every read/write lands in `audit_events`.

## Docker

```sh
SESSION_SECRET=$(openssl rand -base64 32) \
UPLOAD_KEY=$(openssl rand -base64 32) \
docker compose up --build -d
```

App on `:3000`, data on the `thyrocare-data` volume, healthcheck on
`/api/health`. `docker compose --profile monitoring up` adds Prometheus and
Grafana.

## Documentation

- [`docs/architecture.md`](docs/architecture.md) — context, request path and ER diagrams
- [`docs/care-loop.md`](docs/care-loop.md) — the clinician–patient connection, identity rule, codes, notifications, lifecycle
- [`docs/openapi.yaml`](docs/openapi.yaml) — OpenAPI 3.1 contract for `/api/*`
- [`docs/threat-model.md`](docs/threat-model.md) — assets, STRIDE, residual risks
- [`docs/fhir.md`](docs/fhir.md) — endpoints, scopes, mapping, limits
- [`docs/runbook.md`](docs/runbook.md) — env, backup, restore, key rotation, troubleshooting
- [`docs/rubric.md`](docs/rubric.md) — claim → code → test → command
- [`docs/test-report.md`](docs/test-report.md) — latest results and manual checks

## Limitations

- Demo, not a medical device: no OCR, no prescribing, and no push channel to a
  phone. Notices go to email (Resend), a JSON webhook, or the in-app inbox.
- SQLite is one file. Rate limits and the event tail are in the database, so a
  restart or a second process on the same database converges; hosts that do not
  share the database still need a shared store (Redis) for limits and events.
- Password reset posts to `RESET_WEBHOOK_URL`, otherwise sends through Resend
  when configured; with neither, local dev shows the link. MFA recovery codes are
  not implemented — clearing `mfa_secret` is an operator task.
- FHIR is a structural subset, not HL7-validator certified.
- CSP is report-only; enforcing it needs nonces.
- The scheduler is opt-in (`SCHEDULER_ENABLED=1`) and every tick is idempotent;
  without it, or without a caller for `/api/cron/tick`, notices are raised on the
  next page load.
- Email needs `RESEND_API_KEY` + `NOTIFY_FROM`; a generic JSON webhook also works.
  Without either, notices are in-app only and marked that way.
- Clinician identity is a clinic attestation by default. Set
  `CLINICIAN_VERIFY_URL` to use an external registry; a refusal blocks the grant.
- Messages are one thread per patient/clinician pair. A care team can include
  several clinicians, each with a role; one live grant per pair is deliberate.
- Rate limits and the event tail are durable in SQLite, so a restart or a second
  process on the same database converges. Hosts that do not share the database
  still need Redis (or another shared store) for cross-host limits and events.
- Metrics and the in-process listener remain per-process; the SSE route tails the
  durable event table, so pages still converge.
