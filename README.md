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
- **Labs** — upload a photo or PDF (10 MB limit, magic-byte check), confirm the
  extracted values, correct them as a new version. Originals are encrypted at
  rest and never rewritten.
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
- **Clinician view** — only patients with an active grant, review queue,
  symptom filters, new/worsening flags, adherence ring, private notes, and
  "mark reviewed".
- **Real-time** — SSE pushes dose, check-in, lab, access and sensor events; the
  client falls back to polling when the stream is unavailable.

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
| Sharing | Time-limited grants with `summary` / `labs` / `files` scopes |
| API | Read-only FHIR R4 subset under `/api/fhir/*`; gateway ingest at `POST /api/sensor/readings` |
| Real-time | `globalThis` event bus + SSE route, per-user scope |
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
- [`docs/openapi.yaml`](docs/openapi.yaml) — OpenAPI 3.1 contract for `/api/*`
- [`docs/threat-model.md`](docs/threat-model.md) — assets, STRIDE, residual risks
- [`docs/fhir.md`](docs/fhir.md) — endpoints, scopes, mapping, limits
- [`docs/runbook.md`](docs/runbook.md) — env, backup, restore, key rotation, troubleshooting
- [`docs/rubric.md`](docs/rubric.md) — claim → code → test → command
- [`docs/test-report.md`](docs/test-report.md) — latest results and manual checks

## Limitations

- Demo, not a medical device: no OCR, no prescribing, no clinician
  notification, no reminders outside the app.
- Single instance: SSE and rate limits are in-process; SQLite is a single file.
  Scale-out needs an external bus and database.
- Password reset posts a one-time link to `RESET_WEBHOOK_URL`; without a mail
  webhook nothing is sent. MFA recovery codes are not implemented — clearing
  `mfa_secret` is an operator task.
- FHIR is a structural subset, not HL7-validator certified.
- CSP is report-only; enforcing it needs nonces.
