# ThyroCare design handoff

Updated: 2026-12-17 · branch `design/task-first-experience` · baseline `4c232ac` (main)

## Current state

The Nord-inspired light design has been rolled out across the product shell and the main patient,
clinician, admin and public routes, keeping ThyroCare's apricot `#ffad71` accent, dual-lobe brand
mark and the deep-petrol luminous thyroid visual. See `docs/design-system.md` for tokens/rules and
`docs/redesign-audit.md` for the route ledger, evidence and limits. `docs/test-report.md` records
the verification run.

- Patient home is now `/today` (`lib/session.ts`, setup redirect, nav and back links updated).
  `/thyroid` remains the focused anatomy stage and keeps the Today tab active.
- The rejected earlier redesign is still preserved only on
  `backup/redesign-attempt-2026-12-17`; nothing from it was merged back.
- The working SQLite database was not reset. Four non-demo accounts remain; `demo:reset` still
  requires `--yes`.
- Disposable QA copies were used for mutation, role-boundary and screenshot runs. `localhost:3000`
  continues to run the production build against the working demo database for review.

## Changed surface map

- Shared theme/navigation: `app/globals.css`, `components/BottomTabs.tsx`, `app/layout.tsx`,
  auth/admin inline link colours, `app/global-error.tsx`.
- Patient: `app/(main)/today/page.tsx` (new task-first home), `thyroid`, `journal`, `records`,
  `records/labs/[id]`, `medications`, `check-in`, `prepare`, `prepare/share`, `prepare/preview`,
  `settings`, `start`; `components/PrepareSlip.tsx`; `components/DoseResponse.tsx`.
- Clinical accuracy: `pendingResult` in `lib/queries.ts`; Today/Thyroid and the existing
  confirmed-only `latestResult` are kept separate; tests added in `tests/unit/queries.test.ts`.
- Clinician: `app/clinician/page.tsx`, `app/clinician/patients/[id]/page.tsx` (accessible textarea
  labels, responsive filter grid, light theme, read-only/amend scope copy retained).
- Public: `app/page.tsx`, `public/landing/app-today.webp` (replaces `app-thyroid.webp`),
  `app-checkin-screen.webp`, `app-share-screen.webp`, plus `public/thyroid/rest.webp`.
- Evidence: `docs/design-review/*.png`.

## Verification snapshot

- `npm run check`: pass — typegen, typecheck, ESLint, 24 test files / **144 tests**, coverage
  thresholds pass (lines 90.28%, statements 86.60%, functions 87.07%, branches 72.12%).
- `npm run build`: pass.
- Browser matrix: 252 route/viewport combinations at 320/390/768/900/1024/1280 px; zero structural
  overflow/label/alt/duplicate-ID/console findings.
- Interaction run: 19/19 checks passed on a disposable copy (dose answer/edit race fixed and
  confirmed, lab confirm -> Today, normal check-in, emergency gate, filter, profile save, desktop
  check-in sheet, scoped amend boundary, FHIR 403/200, revocation denial, role redirects).
- Targeted checks: keyboard focus 3 px solid outline, reduced motion disables animation, print
  preview hides navigation/actions.

## Open items / next careful steps

1. If the user asks for more polish, run a real usability pass with patients/clinicians before
   adding more surfaces; do not reintroduce stacked dashboard cards.
2. Consider checking an E2E suite into the repo if browser evidence must run in CI.
3. A real screen-reader walkthrough (VoiceOver/NVDA) and physical-device test remain outstanding.
4. Admin destructive submits (verification/suspension/clinic changes) should get the same
   disposable-DB interaction coverage when touched next.
