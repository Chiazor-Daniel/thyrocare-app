# Test report — 2026-12-06

Environment: Linux, Node 22.22.2, npm, Vitest 5 (v8 coverage, forks pool).
Command: `npm run check` (typegen → `tsc --noEmit` → ESLint → `vitest run
--coverage`), then `npm run build`.

## Result

| Stage | Result |
|---|---|
| Typegen | pass |
| Typecheck | no errors |
| Lint | no warnings |
| Tests | **18 files, 102 tests, all passing** |
| Coverage thresholds (`lib/**`: 70% lines/functions/statements, 60% branches) | pass |
| Production build | pass; `/settings` and all existing routes build |

## Coverage (v8, `lib/**` only)

| Metric | Result |
|---|---|
| Statements | 90.23% (656/727) |
| Branches | 74.55% (334/448) |
| Functions | 89.75% (149/166) |
| Lines | 93.64% (575/614) |

Lowest-covered modules: `lib/env.ts` 53.8% statements (boot-time validation is
partly environment-specific), `lib/alerts.ts` 81.8%, `lib/rules.ts` 78.6% –
the uncovered lines are guard paths and unreachable branches.

## Suites

**Unit (16):** access, alerts, crypto, events, fhir, log, metrics, password,
queries, red-flags, resilience, schedule, session, symptoms, totp, validation.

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

## Not covered

- React page components have no unit tests; they are verified by the build and
  manually. No Playwright E2E suite is checked in.
- SSE delivery is tested at the bus level (`tests/unit/events.test.ts`), not
  through a real browser connection.
- Docker image build is exercised in CI, not in this local report.
- The extractor is a deterministic demo fixture; OCR quality is not tested.
- One cosmetic Vitest warning about `__dirname` in an ESM config appears in the
  log; it does not affect results.
