# Test report — 2026-12-11

Environment: Linux, Node 22.22.2, npm, Vitest 5 (v8 coverage, forks pool).
Command: `npm run check` (typegen → `tsc --noEmit` → ESLint → `vitest run
--coverage`), then `npm run build`.

## Result

| Stage | Result |
|---|---|
| Typegen | pass |
| Typecheck | no errors |
| Lint | no warnings |
| Tests | **24 files, 142 tests, all passing** |
| Coverage thresholds (`lib/**`: 70% lines/functions/statements, 60% branches) | pass |
| Production build | pass; all routes build, including the care-loop screens |

## Coverage (v8, `lib/**` only)

| Metric | Result |
|---|---|
| Statements | 87.92% (1027/1168) |
| Branches | 72.93% (520/713) |
| Functions | 88.23% (225/255) |
| Lines | 91.35% (919/1006) |

The new `lib/care.ts` and `lib/notify.ts` are covered by dedicated suites; the
lowest coverage remains `lib/env.ts` (boot-time branches), `lib/alerts.ts`, and
the FHIR guard paths. Page and action wiring is still not covered by automated
tests — the walkthrough below is the evidence for it.

## Suites

**Unit (22):** access, alerts, care, crypto, events, fhir, log, metrics, notify,
password, product-metrics, queries, red-flags, resilience, schedule, scheduler,
sensor, session, symptoms, totp, validation, verification. The care suite covers
both invitation directions, wrong-role/re-used/expired codes, the unverified
refusal, direct-grant replacement, care-team roles, the daily view ledger,
two-way messages and read receipts, visits, and expiry notices. The notify suite
covers dedupe, the skipped state, a real webhook POST, and the Resend payload.
The scheduler suite proves reminders are idempotent; verification covers the
clinic fallback and a registry refusal.

**Integration (1):** `tests/integration/db.test.ts` — temp database, schema and
seed, versioned lab corrections, audit writes, busy-retry behaviour.

**Property (1):** `tests/property/adherence.test.ts` — fast-check: answered =
total − unanswered, rate stays in [0, 1].

## Care-loop walkthrough (2026-12-11, production build, disposable database)

Signed in through the demo cards at `localhost:3100` with a fresh
`DATA_DIR`:

1. **Amara** → `/prepare/share` → "Create a code" returned `TXWM88HP` (7 days,
   summary + labs). The open-code row appeared and offered Cancel.
2. Signed out; **Dr Adaeze** → `/clinician` showed "Verified · registration
   MDCN-0000". Claiming `TXWM88HP` redirected to Amara's record with the toast
   "You can now open Amara Eze's record."
3. The record rendered within scope: summary and labs, no amend form, and
   "Medication changes were not included in this grant."
4. Opening the record created a dated `grant_views` row and a patient notice.
5. Clinician sent a message; Amara's `/prepare/share` showed it as new, and
   "Mark 1 read" produced a read receipt on the clinician side.
6. Amara added a visit for 12 Dec 09:00 with Dr Adaeze; `/prepare/preview?appt=1`
   printed "For the visit on Saturday 12 December at 09:00 with Dr Adaeze Nwosu."
7. Dr Adaeze saved a post-visit note; the appointment became Completed and the
   note appeared for the patient in Prepare.
8. Amara ended access; the toast read "Access ended. Dr Adaeze Nwosu was
   notified.", the row became Revoked with the ended date, and the clinician's
   list no longer offered the record.
9. `/prepare/share` showed the notification ledger with each delivery state
   ("in-app only" with no webhook configured).

## Limits removed (2026-12-11)

Same production build, fresh database, `CRON_SECRET` set:

1. `POST /api/cron/tick` with the bearer token returned
   `{"ok":true,"grantsChecked":1,"remindersQueued":0,"deliveredUsers":0}`;
   without the token it returned 401.
2. Inserted a visit 12 hours out, ran the tick again:
   `remindersQueued: 2` and the two `appointment-reminder:<id>:24` rows appeared
   (patient + clinician), each `skipped` in-app because no mail provider was set.
3. Two-way thread: clinician message → patient reply from Shared access →
   clinician saw the patient reply, "Mark 1 read" cleared it and wrote the
   patient receipt.
4. Care-team role: patient set the grant to `primary`; the row persisted.
5. `patient_messages.sender_role` held `clinician` and `patient`; the patient's
   reply was read by the clinician, not by the patient's own read action.
6. Unit suites exercised the Resend payload against a local HTTP server, the
   registry verification adapter (accept/refuse/unavailable), durable rate
   limits, and the `live_events` tail used by SSE.
7. Role walkthrough at 390×844: landing → demo sign-in → patient. The phone home
   now exposes **Care team** and **Prepare visit**; a returning patient sees the
   care team, messages and views before the collapsed "Add another clinician";
   a clinician lands on Identity → **Shared with you** → invite/claim. The
   landing Sharing copy and image now describe the code handshake.

## Review fixes (2026-12-12)

Three issues found by walking the app as each demo role, plus one found while fixing them:

1. **Demo data now matches the grant.** The seeded grant covers patient 2's
   labs, but the clinician screen said "No lab results recorded". A demo-only
   backfill (`backfillDemoLabs` in `lib/db.ts`) gives the sharing demo patient
   one confirmed three-result panel when they have none. Demo mode only,
   idempotent, never touches a non-demo account. The FHIR test that asserted
   "access is allowed, the set is empty" now expects the three observations.
2. **Threads read oldest first.** `messagesForPatient` and
   `messagesForClinician` took the newest N rows and returned them newest
   first, so a reply appeared above the message it answered. Both now return
   the same window in chronological order, with a test pinning the order.
   Correction to the earlier walkthrough note: the two screens did **not**
   disagree — both were newest first; only the patient had a reply, which made
   them look different.
3. **The care loop is reachable from the desktop rail.** The rail had only
   Thyroid, Journal and Records, so a desktop patient could reach the care team
   solely through a link at the foot of the home page. It now carries a **Care**
   group with **Care team** and **Prepare visit** (hidden below 900 px, where
   the phone home already shows the two-up control).
4. The clinician's Lab results card said nothing when a grant included
   original files and none existed. It now says so.

Verification: `npm run check` (typegen, typecheck, lint, 143 tests) and
`npm run build` pass. No browser pass was run after these edits — the three
screens are covered by tests and the build, not by a signed-in walkthrough.

## Demo readiness (2026-12-14)

The demo is now self-maintaining and resettable:

- **Stale grants renew on boot.** A demo database seeded eight days earlier
  opened with an expired care team, so the clinician screen read "access
  ended" — the loop looked broken while the code was fine. `backfillDemoCare`
  in `lib/db.ts` re-issues the seeded patient↔clinician grant when its latest
  copy has expired. A grant revoked on purpose stays revoked.
- **The seed opens on a conversation.** Fresh databases get a three-message
  thread (one read note, one answered reply, one unread note that lights the
  badge) and a visit three days out, so the patient's home, the thread and the
  printable summary all have content on first load.
- **`npm run demo:reset`.** Moves the database to `data/backups/<time>/` and
  lets the next boot seed a fresh one. It refuses to run while a server holds
  the file, and refuses when the database holds non-demo accounts unless
  `--yes` is passed.
- **Sign-in explains itself.** The demo block shows the shared demo password,
  and a rejected password now points at it instead of saying only "not
  recognised".
- **The desktop home ends in "Your care".** The two duplicate footer links
  became one block: who can open the record and how long is left, the unread
  count, and the booked visit. The panel no longer leaves an empty column.

Verified on a fresh database: `/prepare/share` renders the seeded thread,
`/clinician/patients/2` renders the same three messages oldest first with the
labs and "7 days left". `npm run check` and `npm run build` pass.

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

## Redesign verification — 2026-12-17 (Nord-inspired light pass, production build)

Branch `design/task-first-experience` at post-revert baseline `4c232ac`; working database preserved.

### Automated

- `npm run check`: **pass** — typegen, `tsc --noEmit`, ESLint, Vitest (`24` files, **144 tests**,
  all passing) and coverage thresholds.
- Coverage (`lib/**`): statements 86.60%, branches 72.12%, functions 87.07%, lines 90.28%.
  `lib/queries.ts` 95.50% statements / 98.71% lines after adding `pendingResult`.
- `npm run build`: **pass**; Next.js production build completes for patient, clinician, admin,
  public and API routes.
- `git diff --check`: pass.
- New unit test: `pendingResult` returns an unconfirmed TSH separately while `latestResult`
  keeps returning only the latest confirmed value; session/home tests updated for `/today`.

### Browser matrix

A local production server was started on port `3100` against a disposable SQLite `.backup` copy.
Chromium via Playwright loaded patient Amara and Grace routes, clinician routes, clinic/system
admin routes, public/auth routes and `/status` at **320, 390, 768, 900, 1024 and 1280 px**
(42 route instances × 6 widths = **252 page/viewport combinations**). Results: **0** findings for
horizontal overflow (after excluding intentional horizontal scroll strips), duplicate IDs, missing
image alt text, unnamed visible interactive controls, unlabeled visible form fields or console
errors. The first matrix (before a clinician filter-grid fix and a 320 px medication-time fix)
found and fixed real narrow-screen overflow.

### Interaction and permission checks (disposable database)

19/19 checks passed in a production-build Playwright run:

1. Grace Today shows pending lab review and “No confirmed lab values yet”; extracted 3.2 is not
   presented as confirmed.
2. Dose first answer records and shows `Taken` for today's row.
3. The checked-state edit opens a confirmation dialog, replaces with `Delayed`, closes the dialog
   and persists after reload. (This run found an optimistic-state race in `DoseResponse`; fixed
   before the final pass.)
4. Confirming extracted labs on `/records/labs/4` shows “Values confirmed”, clears Today's review
   prompt and makes TSH 3.2 mIU/L with reference 0.4–4.0 patient-confirmed.
5. Phone `Start check-in` opens `/check-in`; choosing Fatigue + Mild, Continue, Review, Save
   redirects to Today with the confirmation toast and appends the entry to Journal.
6. Chest pain + Severe shows the emergency flag; Save is disabled until acknowledgement, then
   saves with the emergency flag in Journal.
7. Care history tab loads and the event filter returns dose rows.
8. Saving the profile from `/settings` produces “Profile saved”.
9. Desktop 1280 px `Start check-in` opens the light `.checkin-sheet` at x≈819, width≈461 and closes
   with Back.
10. Amara Today displays TSH 3.2 mIU/L, reference 0.4–4.0, sample 28 Nov, patient-confirmed.
11. Clinician read-only grant says medication changes were not included and renders no amend form.
12. Clinician FHIR: patient 1 → 403 (no name leak); patient 2 → 200 with active grant.
13. Adding `amend` in the disposable copy reveals the amend form; no overflow at 320 px.
14. Unshared patient page shows generic “Record not shared” with no identity/value leakage.
15. Clinician visiting `/today` redirects to `/clinician`.
16. Revoking Grace's access ends the grant, closes clinician access to `/clinician/patients/2`
    (generic denial) and removes Grace from the worklist.
17. Clinic admin has no patient record text and receives 403 from patient FHIR; `/clinician`
    redirects to `/clinic-admin`.
18. System admin opening `/clinic-admin` redirects to `/system-admin`; FHIR Bundle → 403.
19. Anonymous `/today`, `/clinician`, `/clinic-admin`, `/system-admin` all redirect to `/sign-in`.

### Accessibility / output checks

- Keyboard Tab order on Today visits Account, Start check-in, Open journal and the four dose
  buttons with a visible `3px solid` focus outline.
- `prefers-reduced-motion: reduce`: page animation is `none`, button transition `0s`.
- Print media on `/prepare/preview`: tabs and topbar hidden, white background, width stays 390 px
  with no horizontal overflow.
- Clean production screenshots for phone/tablet/desktop and role surfaces are in
  `docs/design-review/` (27 captures listed in `docs/redesign-audit.md`).

### Not covered in this run

- No screen-reader walkthrough (VoiceOver/NVDA), physical-device test or moderated usability study.
- Browser checks are ad hoc Playwright scripts, not checked into the repository as an E2E suite.
- Admin staff verification, suspension/reactivation and clinic-edit form submissions were not
  executed after the restyle; permission boundaries and page layouts were checked.
- No 200% text-resize simulation was rerun in this pass; phone matrix includes 320 px.
