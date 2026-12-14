# Runbook — ThyroCare

Operational guide for running the app locally and as a single Docker
container. Everything is one Node process, one SQLite file and one uploads
directory.

## Layout

| Path | Contents |
|---|---|
| `$DATA_DIR/thyrocare.db` (+ `-wal`, `-shm`) | All relational data |
| `$DATA_DIR/uploads/` | Encrypted lab files (`TCENC1`) |
| `.next/standalone` | Production server (`node server.js`) |

Defaults: `DATA_DIR=./data`; `TC_DB_PATH` and `TC_UPLOADS_DIR` override the two
paths independently. The container sets `DATA_DIR=/data` on a named volume.

## Environment

Required in production (`lib/env.ts` fails fast otherwise):

| Variable | Meaning |
|---|---|
| `SESSION_SECRET` | 32+ chars; signs session cookies |
| `UPLOAD_KEY` | 32 bytes, base64; AES-256-GCM key for lab files |
| `APP_BASE_URL` | Used for cookie security decisions and absolute links |

Optional:

| Variable | Default | Meaning |
|---|---|---|
| `DATA_DIR` / `TC_DB_PATH` / `TC_UPLOADS_DIR` | `./data` | Storage |
| `DEMO_MODE` | `1` | One-click demo identity cards |
| `DEMO_PASSWORD` | `thyrocare-demo` | Password hashed into `*@demo.local` on first boot |
| `DEMO_MFA_SECRET` | unset | Base32 TOTP secret seeded onto the demo clinician |
| `MFA_ENFORCED` | `0` | Steps up sign-in for users that have an MFA secret |
| `COOKIE_SECURE` | auto | `1` only when served over HTTPS |
| `SENSOR_INGEST_KEY` | unset | Bearer key for `POST /api/sensor/readings`; unset means the endpoint refuses every request |
| `METRICS_TOKEN` | unset | Bearer token for `/api/metrics`; without it production returns 404 |
| `ALERT_WEBHOOK_URL` | unset | JSON POST on failed/5xx actions |
| `RESET_WEBHOOK_URL` | unset | Receives a JSON POST `{email, link, expires_at}` for password resets; when unset, Resend is used if configured, otherwise local dev shows the link |
| `RESEND_API_KEY` + `NOTIFY_FROM` | unset | Resend email delivery for care notices and visit reminders |
| `RESEND_API_URL` | `https://api.resend.com/emails` | Override only for a compatible gateway or tests |
| `NOTIFY_WEBHOOK_URL` | unset | Generic JSON delivery when Resend is not configured |
| `SCHEDULER_ENABLED` | `0` | Starts the in-process scheduler (`1` to enable) |
| `SCHEDULER_INTERVAL_MS` | `900000` | Scheduler interval, floor 60 s |
| `CRON_SECRET` | unset | Bearer token for `GET/POST /api/cron/tick`; unset disables the endpoint |
| `CLINICIAN_VERIFY_URL` | unset | External registry adapter; receives `{name, licenseId}`, returns `{verified, reference?}` |
| `CLINICIAN_VERIFY_TOKEN` | unset | Bearer token for the registry adapter |
| `LOG_LEVEL` | `info` | pino level |

`.env.example` lists the same names. Copy to `.env.local` for local runs.

## Local development

```sh
cp .env.example .env.local
npm install
npm run dev            # http://localhost:3000
```

Sign in with the demo cards (`amara@demo.local`, `grace@demo.local`,
`adaeze@demo.local`) and `DEMO_PASSWORD` (default `thyrocare-demo`).

Checks:

```sh
npm run check          # typegen, tsc, eslint, vitest + coverage
npm run build
```

## Scheduler, mail and verification

The care loop is idempotent, so it can be driven from more than one place:

```sh
# In-process interval (single host):
SCHEDULER_ENABLED=1 SCHEDULER_INTERVAL_MS=900000 node .next/standalone/server.js

# External cron (works when timers are not reliable), every 15 minutes:
curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://app.example/api/cron/tick
```

A tick raises the 3-day/1-day expiry notices and the 24-hour visit reminders,
then flushes pending notifications. Every notice has a dedupe key, so running it
twice adds nothing.

For email, either configure Resend (`RESEND_API_KEY`, `NOTIFY_FROM`) or point
`NOTIFY_WEBHOOK_URL` at a mail bridge. With neither configured, notices are
stored in-app and marked `skipped`; the UI says "in-app only".

Clinician verification uses the clinic administrator's registration-number
attestation by default. To use a registry, set `CLINICIAN_VERIFY_URL` (and
`CLINICIAN_VERIFY_TOKEN` if needed). The adapter POSTs `{name, licenseId}` and
accepts only `{verified: true}`; a refusal blocks the grant.

Rate limits and live events are stored in SQLite, so they survive a restart and
two processes on the same database see the same state. Hosts that do not share
the database need Redis for cross-host limits/events.

## Production, bare metal

```sh
npm ci
npm run build
SESSION_SECRET=... UPLOAD_KEY=... APP_BASE_URL=https://... DATA_DIR=/var/lib/thyrocare node .next/standalone/server.js
```

`next start` also works but does not include the standalone tracing. `public/`,
`.next/static` and `fixtures/` must sit next to `server.js` if you assemble the
standalone output by hand; the Dockerfile already does this.

## Docker

```sh
SESSION_SECRET=$(openssl rand -base64 32) \
UPLOAD_KEY=$(openssl rand -base64 32) \
docker compose up --build -d
```

- App on `:3000`, data on the `thyrocare-data` volume.
- Health: `curl -fsS http://localhost:3000/api/health` → `{ ok: true }`.
- Metrics: `curl -H "Authorization: Bearer $METRICS_TOKEN" http://localhost:3000/api/metrics`.
- Sensor demo: `node --env-file=.env.local scripts/sensor-sim.mjs` posts one heart rate every 5 s to `POST /api/sensor/readings`; open `/records?tab=vitals` and watch it update without a reload. Each stored reading is also served as a FHIR R4 `Observation` (LOINC 8867-4, UCUM `/min`) and can never be edited or deleted through the app. Rotating the key means editing `.env.local` and restarting the app.
- Monitoring profile: `docker compose --profile monitoring up -d` adds
  Prometheus `:9090` and Grafana `:3002` (anonymous viewer).

Logs: `docker compose logs -f app` — pino JSON lines, one access line per
request from `proxy.ts`, `x-request-id` on both the header and the line.

## Hardened deployment

The files above describe the public student demo: demo sign-in on, plain-HTTP
cookies, MFA not enforced, no metrics token. That is deliberately open for
reviewers. For a hardened deployment, use the overlay:

```sh
APP_BASE_URL=https://thyrocare.example.com \
SESSION_SECRET=$(openssl rand -base64 32) \
UPLOAD_KEY=$(openssl rand -base64 32) \
METRICS_TOKEN=$(openssl rand -hex 24) \
docker compose -f compose.yaml -f compose.hardened.yaml up -d --build
```

The overlay sets `COOKIE_SECURE=1`, `MFA_ENFORCED=1`, `DEMO_MODE=0` and requires
`APP_BASE_URL` to be the public HTTPS URL and a `METRICS_TOKEN`. Verify on
`/system-admin`: secure cookies and MFA read on, demo sign-in reads off, and
the metrics token reads on. `/api/metrics` without the bearer token returns 404,
and the sign-in page shows no demo cards.

Sensor ingest stays simulated until a physical device is available; start
`scripts/sensor-sim.mjs` against this deployment to stream readings live.

## Database

SQLite is opened with WAL, `busy_timeout=5000` and `synchronous=NORMAL`.
Schema creation and the column backfills in `lib/db.ts` are idempotent
(`CREATE TABLE IF NOT EXISTS`, `PRAGMA table_info` checks), so upgrading means
replacing the image and restarting; there is no separate migration command.

### Backup

Stop writes or accept a WAL-consistent copy. Safest:

```sh
docker compose exec app node -e "
  const {DatabaseSync}=require('node:sqlite');
  new DatabaseSync('/data/thyrocare.db').exec(\"VACUUM INTO '/data/backup.db'\");
"
docker compose cp app:/data/backup.db ./thyrocare-$(date +%F).db
```

For a hot copy without stopping the app, copy `thyrocare.db`, `-wal` and
`-shm` together; copying only the main file can lose the latest transactions.
Also archive `uploads/` (encrypted files are useless without `UPLOAD_KEY`).

### Restore

Stop the app, replace `/data/thyrocare.db` with the backup, keep
`uploads/` from the same backup set, start. If the backup was taken with
`VACUUM INTO`, no `-wal`/`-shm` files are needed.

### Key rotation

- `SESSION_SECRET`: rotate freely; all sessions sign out.
- `UPLOAD_KEY`: **rotating it makes existing lab files unreadable**. There is no
  re-encryption tool. Keep the old key until files are migrated, or treat lab
  file loss as an accepted consequence of rotation.
- Bump `users.session_version` to revoke one user's sessions without rotating
  the secret:
  `UPDATE users SET session_version = session_version + 1 WHERE id = ?;`

### Operator tasks without UI

Password reset has a UI flow (`/forgot-password`), but delivery is only through
`RESET_WEBHOOK_URL`; without a mail webhook the link is logged in development
and never sent in production. MFA recovery codes are not implemented, so an
MFA reset needs shell access. With the app stopped:

```sh
# Password: generate a scrypt hash with the app's own helper, then update the row.
node --experimental-strip-types --no-warnings \
  -e "import('./lib/password.ts').then(m=>console.log(m.hashPassword(process.argv[1])))" 'new-password'
# MFA: clear the secret so the user can re-enrol at /mfa/setup.
sqlite3 /data/thyrocare.db "UPDATE users SET mfa_secret=NULL, mfa_enrolled_at=NULL, session_version=session_version+1 WHERE id=4;"
```

Demo clinician MFA code: `DEMO_MFA_SECRET=<base32> npm run demo:totp`.

## Health, metrics and alerts

| Signal | Where |
|---|---|
| Liveness + DB + uploads writability | `/api/health` (503 when either dependency fails) |
| Action outcomes, rate limits, alerts, SSE connections, HTTP responses, DB size, uptime | `/api/metrics` (`lib/metrics.ts`) |
| Human status page | `/status` |
| Audit trail | `audit_events` table (`fhir.read`, `checkin.saved`, `lab.*`, `share.*`, `clinician.*`, `auth.*`, `profile.updated`, `setup.completed`) |

Alert webhook payloads are best-effort: failures are counted in
`thyrocare_alerts_total` and the circuit breaker opens after repeated failures.
The user request never fails because an alert could not be delivered.

Useful queries:

```sh
sqlite3 /data/thyrocare.db "SELECT action, count(*) FROM audit_events GROUP BY action ORDER BY 2 DESC;"
sqlite3 /data/thyrocare.db "SELECT * FROM audit_events ORDER BY id DESC LIMIT 20;"
```

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Boot error `Invalid environment` | A variable failed zod validation; the message names the field |
| `Production requires SESSION_SECRET, UPLOAD_KEY` | Set both before `node server.js` |
| `/api/metrics` 404 in production | `METRICS_TOKEN` unset; set it in the app and the scraper |
| `SQLITE_BUSY` under load | Writes already retry; check for a second writer (sqlite3 shell left open) |
| Lab download shows an error | `UPLOAD_KEY` changed after upload, or file copied without the key |
| Demo cards missing | `DEMO_MODE=0` or the seed was removed |
| Clinician sees no patients | Grant expired/revoked or lacks the `summary` scope |
| Reset email never arrives | `RESET_WEBHOOK_URL` unset, or its receiver is down; the request still succeeds, and dev logs the link |
| SSE not live behind a proxy | Proxy must not buffer; the route sends `X-Accel-Buffering: no`. If frames are still held (Cloudflare quick tunnels do this), `LiveUpdates` starts a 12 s polling fallback when the stream's `ready` frame does not arrive within 8 s |
