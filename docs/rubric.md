# Excellence traceability

How the "Excellent" claims map to code, tests and reproducible commands. Row
names follow the INCO rubric themes; they are our wording, not quoted rubric
text.

Each row is checkable: open the file, run the test file, or run the command.
`npm run check` covers every automated test column.

## Requirements and specification fit

| Claim | Code | Test / command |
|---|---|---|
| Red-flag safety flow interrupts and records escalation level | `lib/red-flags.ts`, `components/CheckInWizard.tsx`, `symptom_entries.red_flag_level` | `tests/unit/red-flags.test.ts`; manual: check-in with "chest pain" |
| Check-in captures symptoms, "None of these", "Other", onset, duration, trend, context | `components/CheckInWizard.tsx`, `app/actions.ts#saveCheckIn`, `lib/validation.ts` | `tests/unit/validation.test.ts`, `tests/unit/symptoms.test.ts` |
| Dose adherence excludes unanswered answers | `lib/rules.ts#summariseStatuses` | `tests/unit/access.test.ts`, `tests/property/adherence.test.ts` |
| Next dose and countdown in the patient's time zone | `lib/schedule.ts`, `components/NextDose.tsx` | `tests/unit/schedule.test.ts` |
| Profile editing (name, condition, time zone) | `app/(main)/settings/page.tsx`, `updateProfile` | manual: save and see toast |
| Clinician "mark reviewed" and review queue | `markReviewed`, `app/clinician/page.tsx`, patient record page | manual: patient card flips to Reviewed |
| Patient-confirmed lab values; corrections versioned | `confirmLab`, `correctLab`, `lab_results` | `tests/integration/db.test.ts` |
| Care history filters by event type and date range (§4.6) | `app/(main)/records/page.tsx` history tab | manual: `/records?tab=history&event=lab&from=…` |
| Visit report includes symptoms, dose answers, labs, medication schedule, generated time and disclaimer (§4.6) | `app/(main)/prepare/preview/page.tsx`, `components/PrintButton.tsx` | manual: Prepare → Preview → Print |
| Clinician symptom list filters by severity and date, flags new/worsening | `app/clinician/patients/[id]/page.tsx` | manual: open a patient with a grant |
| Voice check-in (§4.2): record, Deepgram transcript, patient corrects it, AI suggests tick-boxes, patient confirms; source saved as "voice transcription" | `components/VoiceCapture.tsx`, `app/api/transcribe/route.ts`, `lib/deepgram.ts`, `lib/voice.ts`, `suggestFromVoice` | `tests/unit/ai.test.ts`; manual: Check-in → Speak instead |
| AI helper: plain-language lab explainer and visit summary; blocks dose, stop-medicine and diagnosis wording; sends no identity or free text (§5.3, §7, §14) | `lib/ai.ts`, `app/ai-actions.ts`, `components/AiAssist.tsx` | `tests/unit/ai.test.ts` |
| Reminder snooze and dismiss; unanswered never counted as missed (§4.3, §6.3) | `snoozeDose`, `components/DoseResponse.tsx`, `snoozeView` | `tests/unit/dst.test.ts` |
| Reminder times hold across daylight saving and time-zone changes (§14) | `lib/schedule.ts#doseInstantOn` | `tests/unit/dst.test.ts` |
| Downloadable PDF visit summary with generated-on time and disclaimer (§4.6) | `lib/report.ts`, `app/api/report/route.ts` | `tests/unit/report.test.ts`; manual: Prepare → Preview → Download PDF |
| German-ready text resources and a language setting (§4.1) | `lib/i18n.ts`, `app/(main)/settings/page.tsx` | `tests/unit/i18n.test.ts` |
| Fuzz and property tests over every input boundary (zod, upload sniffing, FHIR, red flags, voice, AI screen) | `tests/property/fuzz.test.ts` | `npm run test:ci` |
| §12 usage metrics as aggregates, never clinical outcomes | `lib/product-metrics.ts` | `tests/unit/product-metrics.test.ts`; `/status` |

## Architecture and code quality

| Claim | Code | Command |
|---|---|---|
| Server components + server actions, no client-side data access | `app/**/page.tsx`, `app/actions.ts` | `npx tsc --noEmit` |
| Pure logic separated from I/O (`rules`, `schedule`, `metrics`, `resilience`) | `lib/` | unit tests above |
| Typed database rows, no `any` at boundaries | `lib/types.ts` | `npx tsc --noEmit` |
| Lint and formatting | `eslint.config.mjs` | `npm run lint` |

## Security and privacy

| Claim | Code | Test |
|---|---|---|
| Password (scrypt) + TOTP MFA, session versioning | `lib/password.ts`, `lib/totp.ts`, `lib/session.ts` | `tests/unit/password.test.ts`, `tests/unit/totp.test.ts`, `tests/unit/session.test.ts` |
| Encrypted lab files (AES-256-GCM) | `lib/crypto.ts`, `app/api/lab-files/[id]` | `tests/unit/crypto.test.ts` |
| Every trust boundary validated (zod) | `lib/validation.ts`, `lib/fhir/validate.ts` | `tests/unit/validation.test.ts`, `tests/unit/fhir.test.ts` |
| Grant scope enforced per page, file and API | `lib/access.ts`, `lib/fhir/auth.ts` | `tests/unit/access.test.ts` |
| Four roles with least privilege: patient, clinician, clinic admin, system admin; admins get no patient records and suspended clinicians lose the session | `lib/session.ts`, `lib/fhir/auth.ts`, `app/clinic-admin/page.tsx`, `app/system-admin/page.tsx` | `tests/unit/session.test.ts`, `tests/unit/fhir.test.ts`, `tests/unit/validation.test.ts` |
| Security headers, request ids | `proxy.ts` | `curl -I http://localhost:3000/` |
| Threat model and residual risks | `docs/threat-model.md` | review |

## Data handling

| Claim | Code | Test |
|---|---|---|
| Original upload never mutated; corrections add versions | `lab_files.is_original`, `correctLab` | `tests/integration/db.test.ts` |
| Only confirmed results marked current | `is_current`, `labTrends` | `tests/unit/queries.test.ts` |
| Audit trail for reads and writes | `audit_events`, `lib/db.ts#audit` | `tests/integration/db.test.ts` |
| Backup/restore and key rotation documented | `docs/runbook.md` | review |

## API design

| Claim | Code | Test |
|---|---|---|
| Read-only FHIR R4 subset with `OperationOutcome` errors | `lib/fhir/`, `app/api/fhir/**` | `tests/unit/fhir.test.ts` |
| `CapabilityStatement` and documented limits | `capabilityStatement()`, `docs/fhir.md` | `curl /api/fhir/$metadata` |
| Audited FHIR reads, `no-store` | `fhirGet` | `tests/unit/fhir.test.ts` |
| Machine-readable contract for every HTTP route | `docs/openapi.yaml` (OpenAPI 3.1) | review; paste into an OpenAPI viewer |

## Testing

| Claim | Evidence | Command |
|---|---|---|
| Unit, integration and property tests | 17 unit files, 1 integration, 1 property (111 tests) | `npm run test:ci` |
| Coverage threshold on `lib/**` | 90% statements / 93% lines overall | `npm run test:ci` |
| Results recorded | `docs/test-report.md` | review |

## CI/CD and deployment

| Claim | Code | Where |
|---|---|---|
| Pre-commit gate (typecheck, lint, tests) installed by `npm install` | `.githooks/pre-commit`, `package.json#prepare` | `git commit` |
| Pipeline: install → typegen → typecheck → lint → tests+coverage → build | `.github/workflows/ci.yml` | GitHub Actions |
| Docker image build in CI | same workflow, `docker` job | GitHub Actions |
| Multi-stage image, non-root, healthcheck, volume | `Dockerfile` | `docker build .` |
| Compose stack with optional monitoring | `compose.yaml`, `monitoring/` | `docker compose up --build` |
| Reproducible Node version | `.nvmrc`, `engines` | `node -v` |

## Observability

| Claim | Code | Command |
|---|---|---|
| Structured JSON logs with PHI redaction | `lib/log.ts`, `proxy.ts` | `npm run dev`, observe stdout |
| Prometheus metrics for actions, rate limits, alerts, SSE, responses, DB size, uptime | `lib/metrics.ts`, `app/api/metrics` | `curl /api/metrics` |
| §12 product gauges (check-ins, diary, dose response, lab completeness, sharing) | `lib/product-metrics.ts` | `curl -H "Authorization: Bearer $METRICS_TOKEN" /api/metrics \| grep thyrocare_product_` |
| Token-gated metrics in production | `authorized()` in metrics route | `docs/runbook.md` |
| Human status page | `app/status` | open `/status` |
| Liveness with dependency checks | `app/api/health` | `curl /api/health` |

## Resilience

| Claim | Code | Test |
|---|---|---|
| Retries with backoff/jitter, circuit breaker, webhook isolation | `lib/resilience.ts`, `lib/alerts.ts` | `tests/unit/resilience.test.ts`, `tests/unit/alerts.test.ts` |
| Rate limits on sign-in, MFA, upload, actions | `lib/rate-limit.ts`, `app/actions.ts` | `tests/unit/resilience.test.ts`; metrics counter |
| SQLite busy retries | `lib/db.ts#withBusyRetry` | `tests/integration/db.test.ts` |
| Degradation: SSE → polling, chart → table, DB → error boundary | `components/LiveUpdates.tsx`, `components/TrendChart.tsx`, `app/error.tsx` | manual |
| Real-time updates scoped and private | `lib/events.ts`, `app/api/events` | `tests/unit/events.test.ts` |
| Real-time health-sensor stream: ingest → store → SSE → live d3 chart → FHIR vital-signs | `app/api/sensor/readings/route.ts`, `lib/sensor.ts`, `components/SensorSpark.tsx`, `lib/fhir/mappers.ts#sensorObservationResource` | `tests/unit/sensor.test.ts` |
| ^ demo source is `scripts/sensor-sim.mjs`; no physical sensor is bundled, and any gateway that POSTs to the endpoint works unchanged | | `docs/runbook.md` (Sensor demo) |

## Documentation

| Document | Purpose |
|---|---|
| `README.md` | What it is, how to run, where things live |
| `docs/architecture.md` | Context, request path and ER diagrams (Mermaid) |
| `docs/openapi.yaml` | OpenAPI 3.1 contract for `/api/*` |
| `docs/threat-model.md` | Assets, STRIDE, residual risks |
| `docs/fhir.md` | Endpoints, auth, mapping, limits |
| `docs/runbook.md` | Env, Docker, backup, rotation, troubleshooting |
| `docs/test-report.md` | Latest test and coverage results, manual checks |
| `docs/care-loop.md` | The clinician–patient connection: codes, identity, notices, lifecycle, visits |
| `docs/rubric.md` | This file |

## UX and accessibility

| Claim | Code | Check |
|---|---|---|
| Thyroid identifiable at 390×844 and 1280×800 without scrolling | thyroid screen composition, `ThyroidBust.tsx` | screenshots in the milestone commit; manual resize |
| Focus mode shows whole gland and neck with "Back to overview" | thyroid screen focus state | manual |
| Reduced motion honoured | `app/globals.css` media query | OS setting, reload |
| Visible focus rings, 2 px card lift, press states | `app/globals.css` | keyboard tab, hover |
| Charts have tables and labelled rings | `components/TrendChart.tsx`, `components/AdherenceRing.tsx` | manual + screen reader |
| Safety escalation card | `app/(main)/records/page.tsx` | manual |
