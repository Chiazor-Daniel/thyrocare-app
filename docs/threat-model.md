# Threat model — ThyroCare

Scope: the patient and clinician web app in this repository, run as a single
Next.js instance with SQLite and a local uploads directory. Out of scope: the
host OS, the reverse proxy/TLS terminator, and any future multi-instance
deployment.

## Assets

| Asset | Where | Why it matters |
|---|---|---|
| Symptom check-ins, dose log | `symptom_entries`, `dose_events` | Free text and health status |
| Lab reports and original files | `lab_reports`, `lab_results`, `lab_files`, `data/uploads/` | Clinical measurements and images; most sensitive store |
| Clinician notes | `clinician_notes` | Never shown to patients |
| Session cookie | Browser | Grants the identity of a patient or clinician |
| Share grants | `share_grants` | Who may read which patient record, and which scope |
| Audit log | `audit_events` | Accountability for every read/write |
| Secrets | `SESSION_SECRET`, `UPLOAD_KEY`, `DEMO_MFA_SECRET`, `METRICS_TOKEN` | Session forgery, file decryption, metrics exposure |

## Trust boundaries

1. **Browser → server.** Every request crosses this boundary. Server actions
   and route handlers validate all input with zod (`lib/validation.ts`,
   `lib/fhir/validate.ts`).
2. **Server → SQLite/uploads.** The app is the only writer; the DB file and
   uploads live under `DATA_DIR` and are readable by the OS account running
   the process.
3. **Server → outbound webhooks.** Alert and reset webhooks
   (`ALERT_WEBHOOK_URL`, `RESET_WEBHOOK_URL`) receive operational data only.

## STRIDE

### Spoofing

- Sessions are an HMAC-signed cookie `userId.version.exp.hmac`
  (`lib/session.ts`). Any change invalidates it. `SESSION_SECRET` is required
  in production (`lib/env.ts#assertProductionEnv`).
- Passwords use scrypt with per-password salt (`lib/password.ts`); comparison
  is timing-safe.
- Clinicians with an enrolled secret go through TOTP with a one-step drift
  window (`lib/totp.ts`), and the MFA challenge is rate-limited (`mfa` scope in
  `app/actions.ts`).
- Sign-in attempts are rate-limited per identity; failures are audited as
  `auth.mfa_failed` and successful sign-ins as `auth.signed_in` with an
  `mfa` flag.
- Password or MFA changes bump `users.session_version`, killing every prior
  cookie.

Residual: there is no account lockout beyond the in-process limiter, and the
limiter is per-instance.

### Tampering

- All actions and FHIR routes re-check authorization server-side; none trust
  a hidden field for identity. `canReadPatient` / `activeGrant` decide access.
- Lab uploads are capped at 10 MB and checked by magic bytes before storage
  (`app/actions.ts`), then encrypted with AES-256-GCM (`lib/crypto.ts`,
  `TCENC1` framing, random IV per file).
- Corrections create a new `lab_results` version; the original file row is
  never rewritten (`lab_files.is_original`).
- Parameterised SQL everywhere; no string interpolation of user input.
- FHIR bundle/selection validation is structural (zod); it is not a
  conformant HL7 validator.

Residual: the app does not sign records; an operator with filesystem access
can edit the SQLite file.

### Repudiation

- `audit_events` records actor, patient, action, object, timestamp and request
  id for reads (`fhir.read`), writes (`checkin.saved`, `lab.*`, `share.*`,
  `clinician.note`, `clinician.reviewed`, `profile.updated`,
  `setup.completed`) and auth events.
- Access records are append-only by convention: the app never updates or
  deletes audit rows.
- Residual: there is no hash chain or external log sink, so an operator can
  still alter the local table. Production should ship logs to an append-only
  store.

### Information disclosure

- Patient data is rendered only after a role and grant check; clinician pages
  filter grants to those with the `summary` scope before listing.
- SSE frames carry event types and ids only, never clinical values, and are
  scoped per user (`lib/events.ts`, `app/api/events/route.ts`).
- Lab files are encrypted at rest; downloads stream through an authorization
  check (`app/api/lab-files/[id]`).
- Pino redacts cookies, authorization headers, passwords, tokens, MFA secrets
  and note fields (`lib/log.ts#REDACT_PATHS`).
- Security headers come from `proxy.ts`: CSP (report-only), nosniff,
  frame-ancestors `none`, referrer policy, permissions policy, HSTS in
  production.
- FHIR responses are `Cache-Control: no-store`.
- Sensor ingest (`POST /api/sensor/readings`) requires a shared bearer key
  compared in constant time, is rate-limited (120/min), validates the value
  range, and writes an audit row before publishing an SSE event that carries
  no reading value (`app/api/sensor/readings/route.ts`, `lib/sensor.ts`).
- Residual: the ingest key is shared by the whole gateway, so one leaked key
  can write readings for any patient id. Rotate `SENSOR_INGEST_KEY` and restart
  the app; per-device credentials and a device registry are the upgrade.
- Residual: SQLite itself is unencrypted on disk. Anyone with filesystem
  access reads symptom text, medications and lab values. Mitigate with
  full-disk encryption or an encrypted volume for `DATA_DIR`.
- Residual: CSP is report-only (`content-security-policy-report-only`) because
  Next.js injects inline bootstrap scripts. Enforcing it needs nonces and is a
  deliberate, documented cut.

### Denial of service

- Uploads are size- and type-limited; sign-in, MFA and upload are rate-limited.
- `/api/health` returns 503 if SQLite or the uploads directory is unavailable.
- Outbound webhook failures are wrapped in a circuit breaker and never fail the
  user request (`lib/resilience.ts`, `lib/alerts.ts`).
- Writes retry on `SQLITE_BUSY` with jittered backoff (`withBusyRetry`).

Residual: the in-process limiter and SSE bus are per-instance and reset on
restart. A determined client can still consume CPU with large uploads.

### Elevation of privilege

- Role comes from the session user row, never from a form or query parameter.
- `requirePatient` / `requireClinician` / `requireClinicAdmin` /
  `requireSystemAdmin` guard every page and action.
- Grant scope is checked on every page, every file download and every FHIR
  read; a revoked or expired grant closes access immediately.
- A grant only counts for a clinician whose `verification_status` is `verified`;
  verification is a clinic attestation or a configured registry adapter, and the
  source is stored on the profile.
- Demo sign-in is gated by `DEMO_MODE=1` **and** `users.is_demo=1`
  (`app/actions.ts#demoSignIn`).

Administrators are a separate boundary. `clinic_admin` manages only its own
clinic's staff and settings (`app/clinic-admin/page.tsx`); `system_admin` gets a
read-only operations page with aggregate counts and configuration flags
(`app/system-admin/page.tsx`). Neither role can open a patient record or read a
FHIR resource: `lib/fhir/auth.ts` returns 403 for any role other than `patient`
or an granted `clinician`, and admin pages query no patient tables.

Residual: admin accounts are seeded and have no self-service MFA enrolment; use
the runbook for credential resets.

## Known residual risks

| Risk | Impact | Mitigation / next step |
|---|---|---|
| SQLite and `DATA_DIR` unencrypted | Medium — full record readable with disk access | Disk/volume encryption; restrict permissions to the service account |
| Per-process metrics and listener | Low — gauges are per process; SSE still converges via `live_events` | Aggregate metrics externally; share the database or add Redis across hosts |
| CSP report-only | Low–Medium — weaker XSS defence | Nonce-based CSP; remove `unsafe-inline`/`unsafe-eval` |
| Demo mode left on in production | High — anyone who can reach the app signs in as demo users | Set `DEMO_MODE=0`; demo accounts keep hashed passwords but no cards |
| No audit log shipping | Medium — local tampering possible | Stream pino output to an append-only sink |
| No automated backups | High — data loss on volume loss | Schedule the backup procedure in `docs/runbook.md` |
| No MFA recovery codes | Low — lost device locks clinicians out | Admin reset via runbook; add recovery codes later |
| Shared sensor ingest key | Medium — a leaked key writes plausible-looking vitals for any patient id | Rotate `SENSOR_INGEST_KEY`; per-device credentials and a device registry |
| Registry adapter is unavailable | Medium — verification cannot complete | Fail closed: a configured registry that errors refuses verification; unset means the clinic attestation |
| Mail provider or webhook compromised | Medium — notices expose names and links | Provider is a trusted operational channel; notice bodies carry no clinical values; rotate keys; prefer a dedicated sender |
| Rate-limit table growth | Low — unbounded rows | `reset_at` index and periodic deletion of entries older than 24 h |
| Invitation code guessing | Medium — a guess creates a grant | 8-char code from a 32-symbol alphabet, hashed at rest, 48 h expiry, single use, 10 claims per 15 min per user; verify the resulting grant in the patient's list |
| Unverified clinician with a grant | High — read or amend by an account a clinic has not checked | `activeGrant` requires `verification_status = 'verified'`; unverified accounts never appear in the patient dropdown; clinician-created codes cannot include `amend` |
| Notification content leakage | Medium — a webhook or inbox exposes health detail | Bodies carry no clinical values, only "a record was shared" / "access expires" / "a message exists"; the link holds the detail |
| Notifications not delivered | Medium — a notice is missed | Every notice is a durable row; `delivery_status` is shown in-app; without `NOTIFY_WEBHOOK_URL` the UI says "in-app only" |
| Clinician reads a record the patient did not intend | Medium — a view the patient cannot see | `grant_views` gives the patient a dated "who has looked" ledger and a notification on the first open each day |
