# Test report — 2026-12-07

Environment: Linux, Node 22.22.2, npm, Vitest 5 (v8 coverage, forks pool).
Command: `npm run check` (typegen → `tsc --noEmit` → ESLint → `vitest run
--coverage`), then `npm run build`.

## Result

| Stage | Result |
|---|---|
| Typegen | pass |
| Typecheck | no errors |
| Lint | no warnings |
| Tests | **20 files, 116 tests, all passing** |
| Coverage thresholds (`lib/**`: 70% lines/functions/statements, 60% branches) | pass |
| Production build | pass; `/settings` and all existing routes build |

## Coverage (v8, `lib/**` only)

| Metric | Result |
|---|---|
| Statements | 90.4% (744/823) |
| Branches | 74.55% (378/507) |
| Functions | 90.16% (165/183) |
| Lines | 93.7% (655/699) |

Lowest-covered modules: `lib/env.ts` 53.8% statements (boot-time validation is
partly environment-specific), `lib/alerts.ts` 81.8%, `lib/rules.ts` 78.6% –
the uncovered lines are guard paths and unreachable branches.

## Suites

**Unit (18):** access, alerts, crypto, events, fhir, log, metrics, password,
product-metrics, queries, red-flags, resilience, schedule, sensor, session,
symptoms, totp, validation. The sensor suite covers schema bounds, 401/404/400
paths, the stored reading, the single `sensor` SSE event, the audit row, and the
FHIR Observation mapping in a collection Bundle.

**Integration (1):** `tests/integration/db.test.ts` — temp database, schema and
seed, versioned lab corrections, audit writes, busy-retry behaviour.

**Property (1):** `tests/property/adherence.test.ts` — fast-check: answered =
total − unanswered, rate stays in [0, 1].

## Manual verification (same build)

Performed on a production build with a copied database (`TC_DB_PATH`), so the
working demo data was not modified:

1. Sign-in via demo cards; next-dose countdown reads "in 9 h 41 m · 07:00
   tomorrow" on the thyroid screen.
2. `/settings` saves time zone and returns the "Profile saved" toast.
3. Clinician home shows "Needs review"; opening the patient and pressing
   "Mark reviewed" updates the page to "You last marked this record reviewed on
   6 Dec." and the home card to "Reviewed".
4. Visit summary shows `Content digest c72266741b993ce3`; the same selection
   reproduces it.
5. Records page shows the "When to get help now" card; adherence ring renders
   with a text equivalent.
6. Layout checked at 390×844 and 1280×800: entire thyroid and bust visible,
   no scroll needed to identify the gland, no overlap with the bottom bar.
7. Rebuilt production server: `/sign-in` and `/status` return 200, `/api/health`
   reports database and uploads ok, and `/status` renders the "Product use"
   section with check-in, dose-response, lab-completeness and sharing rows.
8. `/api/metrics` returns 404 without `METRICS_TOKEN` in production as designed;
   the product gauges are covered by `tests/unit/product-metrics.test.ts`.
9. `/clinic-admin` renders the clinic's staff (Adaeze Nwosu, Active) and both
   forms; `/system-admin` renders role counts and configuration flags. Signed
   out, both redirect to `/sign-in`; a system admin opening `/clinic-admin` is
   redirected to `/system-admin`; both admin roles get 403 from
   `/api/fhir/Patient/1` and `/api/fhir/Bundle?patient=1`.
10. Sensor ingest: `POST /api/sensor/readings` with the gateway key returned
   201 for a 74 bpm reading; `/records?tab=vitals` showed "74 bpm", a one-point
   d3 sparkline and the reading row. A second POST (81 bpm) updated the page
   while it stayed open — instantly over SSE on localhost, and within one
   polling tick through the Cloudflare quick tunnel, which buffers event-stream
   frames. `GET /api/fhir/Bundle?patient=1` then contained six `sensor-*`
   Observations with LOINC `8867-4`, `vital-signs`, `/min` and the device
   display. Unauthenticated POST returned 401.

## Not covered

- React page components have no unit tests; they are verified by the build and
  manually. No Playwright E2E suite is checked in.
- SSE delivery is tested at the bus level (`tests/unit/events.test.ts`), not
  through a real browser connection.
- Docker image build is exercised in CI, not in this local report.
- The extractor is a deterministic demo fixture; OCR quality is not tested.
- The new care-history filters and the visit-report medication card were
  verified by typecheck, lint and the production build, not by a signed-in
  browser pass in this round.
- One cosmetic Vitest warning about `__dirname` in an ESM config appears in the
  log; it does not affect results.
