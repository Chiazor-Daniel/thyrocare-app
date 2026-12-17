# ThyroCare design handoff

Updated: 2026-12-17 · branch `design/task-first-experience` · baseline `4c232ac` (main)

## Final state

The final direction is the **original dark ThyroCare identity, refined** — not a light redesign and
not a separate dashboard. `/thyroid` is the patient home; `/today` redirects to it. The dark
petrol canvas has layered warm/cool radial gradients, cards use a subtle sheen/highlight/shadow
system, buttons have clear primary/secondary/danger hierarchy, and all inputs/selects/textareas
use cohesive dark glass surfaces, custom chevrons and warm focus states.

See `docs/design-system.md` for tokens and rules, `docs/redesign-audit.md` for route/evidence
notes and `docs/test-report.md` for the verification log.

## Changed surfaces

- Shared dark system: `app/globals.css` (tokens, gradients, cards, buttons, controls, panels,
  sheets, landing/auth, responsive refinements).
- Home routing: `app/(main)/today/page.tsx` redirects to `/thyroid`; `lib/session.ts` and setup use
  `/thyroid`; `BottomTabs` restores Thyroid as the first tab and keeps the Prepare active-state fix.
- Thyroid home: `app/(main)/thyroid/page.tsx` keeps the luminous stage; shows confirmed latest TSH,
  pending reports without an unconfirmed numeric value, one compact mobile review link, dose
  actions, Start check-in, and Care links at the panel bottom.
- Patient forms/flows: medications (stacking time inputs), check-in, settings, start, records,
  prepare/preview, share (active grant primary, past access collapsed, End access only active).
- Clinician: responsive filter grid, dose-time layout, labelled message/note textareas; scope
  boundaries retained.
- Clinical safety: `pendingResult` in `lib/queries.ts`; `DoseResponse` waits for server action
  before returning to edit mode so overwrite confirmation cannot be raced.
- Public: dark landing + preview images `public/landing/app-thyroid-home.webp`,
  `app-checkin-dark.webp`, `app-share-dark.webp`.

## Verification snapshot

- `npm run check`: pass (typegen, typecheck, ESLint, 24 files / 144 tests; coverage thresholds pass).
- `npm run build`: pass.
- Browser matrix: 240 route/viewport combos across 320/390/768/900/1024/1280 — zero structural
  overflow/label/alt/duplicate-ID/console findings; `/today` redirect separately checked.
- Interactions/permissions: 20/20 passed on a disposable copy (pending-lab handling, dose first
  answer/edit, lab confirmation, check-in, emergency gate, filters, themed controls, profile save,
  desktop check-in sheet, scoped amend, FHIR 403/200, revocation, role guards).
- Clean screenshots: `docs/design-review/` (27 captures).

## Open items

1. The working database was preserved; destructive checks ran only on disposable copies.
2. No real screen-reader or physical-device passage yet; no checked-in E2E suite.
3. Admin destructive submits (verify/suspend/clinic settings) still need the same interactive QA
   when next touched.
4. If further visual polish is requested, build on the dark identity above — do not add a new home
   dashboard or switch to a white theme.
