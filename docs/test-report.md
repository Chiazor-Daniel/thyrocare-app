# Test report — 2026-12-20 (latest)

Command: `npm run check`, then `npm run build`, then a Docker run against an empty root-owned disk.

| Stage | Result |
|---|---|
| Typecheck, lint | no errors, no warnings |
| Tests | **33 files, 189 tests, all passing** (unit, integration, property, fuzz) |
| Coverage, `lib/**` | statements 86.5%, branches 72.5%, functions 88.7%, lines 89.9% |
| Production build | pass |
| Docker image | builds; starts as the app user on a root-owned `/data`; health 200; demo sign-in and PDF download work |

New this round: voice check-in parsing, AI safety screen and prompts, PDF report, German text resources,
daylight-saving and reminder-snooze tests, and fuzz tests over every input boundary
(`tests/property/fuzz.test.ts`). Browser checks covered the voice flow, in-place messaging, reminder
bell, collapsible sidebar and the pick-then-page flows.

---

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

## Dark identity refinement — 2026-12-17 (production build)

Final direction: keep the original dark ThyroCare identity, improve gradients/cards/buttons and
theme all form controls; `/thyroid` is the home and `/today` redirects to it. The light pass was
reverted before this verification. Working database preserved; browser mutations ran on fresh
SQLite `.backup` copies with `TC_DB_PATH`/`TC_UPLOADS_DIR`.

### Automated

- `npm run check`: **pass** — typegen, `tsc --noEmit`, ESLint, Vitest **24 files / 144 tests**
  with coverage thresholds met (statements 86.60%, branches 72.12%, functions 87.07%, lines 90.28%).
- `npm run build`: **pass**; all app/API routes build.
- `git diff --check`: pass.
- Added earlier in the pass and retained: `pendingResult` query test; session tests restored to
  `/thyroid` home.

### Browser matrix

Production server on port `3100` against disposable database copies. Chromium/Playwright loaded
40 route instances (public/auth, patient Amara and Grace, clinician, clinic/system admin) at
**320, 390, 768, 900, 1024 and 1280 px** = **240 page/viewport combinations**. Result: **0**
findings for horizontal overflow (excluding intentional horizontal scrollers), duplicate IDs,
missing image alt, unnamed visible controls, unlabeled visible fields or console errors. `/today`
was separately verified to redirect to `/thyroid` with dark shell and layered body gradients.

### Interaction / permission checks (20/20 passed)

1. `/today` redirects to `/thyroid`; dark layered background present; H1 is “Your thyroid”.
2. Grace’s unconfirmed lab is withheld from the numeric TSH display; mobile shows one compact
   “Lab report needs review” action and no “3.2” value.
3. Dose first answer records and shows `Taken`.
4. Dose edit opens confirmation, closes after saving `Delayed`, and persists after reload.
5. Confirming extracted lab values shows toast, removes the review prompt, stores TSH 3.2 mIU/L
   confirmed, and shows `Patient-confirmed` in Records.
6. Phone Start check-in saves Fatigue + Mild to the journal and returns to `/thyroid?toast=…`.
7. Chest pain + Severe blocks save until acknowledgement; saved entry has emergency flag.
8. Records Care history tab + event filter returns dose rows.
9. Computed styles confirm themed inputs and selects (gradient surface, 12px radius, dark
   color-scheme, custom select SVG chevron, `appearance: none`).
10. Profile save shows “Profile saved”.
11. Desktop Start check-in opens dark docked side sheet (x≈819, width≈461) and closes.
12. Amara Thyroid home displays confirmed TSH 3.2 mIU/L.
13. Clinician read-only grant hides amend form and shows read-only copy.
14. Clinician FHIR: patient 1 → 403 (no name leak); patient 2 → 200.
15. Adding `amend` in disposable copy reveals amend form and fits 320 px (scrollWidth 320).
16. Unshared patient page leaks no identity/value; clinician opening `/thyroid` redirects to `/clinician`.
17. Patient revoking access closes clinician record (generic denial) and removes Grace from worklist.
18. Clinic admin has no patient text and gets 403 on FHIR; `/clinician` redirects to `/clinic-admin`.
19. System admin `/clinic-admin` redirects to `/system-admin`; FHIR Bundle → 403.
20. Anonymous `/thyroid`, `/clinician`, `/clinic-admin`, `/system-admin` all redirect to `/sign-in`.

### Accessibility / output checks

- Keyboard Tab order on the home screen has visible 2px warm outline; primary buttons/CTA switch
  focus outline to white for contrast on apricot.
- `prefers-reduced-motion: reduce`: page animation `none`, transition `0s`.
- Print media on `/prepare/preview`: tabs/topbar hidden, white background, width remains 390px
  with no horizontal overflow.
- 27 clean dark production screenshots in `docs/design/screens/`.

### Not covered

- No screen-reader (VoiceOver/NVDA), physical-device or moderated usability pass.
- Browser checks are ad hoc Playwright scripts, not checked-in E2E tests.
- Admin verification/suspension/clinic-edit submissions were not executed after restyling; access
  boundaries and layouts were checked.
- No 200% text-resize simulation was rerun; 320px phone width was covered.

## Task-first IA restructure — 2026-12-17 (production build)

Direction: preserve the dark ThyroCare identity while separating Access, Messages, Updates,
Prepare/Visits, lab upload, clinician domains and admin workspaces. `/thyroid` remains the patient
home; `/today` and `/prepare/share` are redirects only. Working database preserved; all browser
mutations used disposable SQLite `.backup` copies with `TC_DB_PATH`/`TC_UPLOADS_DIR`.

### Automated

- `npm run check`: **pass** — typegen, `tsc --noEmit`, ESLint, Vitest **24 files / 147 tests**;
  coverage thresholds met.
  - Statements: **86.62%** (1114/1286)
  - Branches: **72.68%** (580/798)
  - Functions: **87.50%** (238/272)
  - Lines: **90.28%** (994/1101)
- `npm run build`: **pass**; all app and API routes build, including `/care/access`,
  `/care/access/new`, `/care/messages`, `/care/updates`, `/prepare/visits`,
  `/prepare/visits/new`, `/records/labs/new`, `/clinician/invite`, `/clinician/messages`,
  `/clinician/notifications`.
- `git diff --check`: pass (see final command output).
- New unit coverage: notification ledger filtering (`excludeKinds`, unread non-message count,
  route targets, kind labels), mark-read exclusion, per-thread patient messages, thread-specific
  unread/read behaviour, clinician unread reply aggregate.

### Browser route matrix

Production server on port 3100/3101 against a fresh disposable copy. Chromium via Playwright loaded
**54 role-specific route instances** at widths **320, 390, 768, 900, 1024, 1280** = **324 combos**:

- Public: `/`, `/sign-in`, `/register`, `/forgot-password`, `/status` (5)
- Patient Amara: home, journal, 4 records tabs, lab upload/detail, 4 care routes, 4 prepare routes,
  medications, check-in, settings, start (22)
- Patient Grace: home, labs tab/detail, care access/messages/updates (6)
- Clinician: worklist, filter, invite/claim methods, messages, updates/filter, 7 patient-record
  tabs, denied record (15)
- Clinic admin: staff, invite, clinic tabs (3)
- System admin: accounts, onboarding, configuration tabs (3)

Result: **324 checks, 0 findings** for horizontal overflow, duplicate IDs, missing image alt,
unnamed visible controls, unlabeled visible fields, missing H1, dark gradient canvas regression,
HTTP errors, unexpected auth redirects, or console errors.

### Interaction and permission walkthrough — 74/74 passed

Run against the final production build on a fresh disposable copy; assertions also queried the copy's
SQLite state.

1. **Guards/boundaries (16):** anonymous protected routes → sign-in; `/today` → `/thyroid`;
   `/prepare/share` → `/care/access`; patient/clinician/clinic-admin/system-admin cross-role
   redirects; admin pages contain no patient identity/clinical values; FHIR 403 for unshared
   patient, 403 for admin roles, 200 for shared clinician.
2. **Navigation & home (4):** phone tabs exact order; dark gradient; desktop Care group; mobile-only
   Care tab hidden on desktop.
3. **Clinical flows (17):** dose first answer and confirmed edit; pending lab withheld from numeric
   TSH; Grace lab confirmation; routine check-in; emergency gate + acknowledgement; direct grant
   scopes; amend form vs read-only medication; record two-column/one-column layout; check-in filter
   stays in tab; message thread/read/reply; clinician inbox/mark-read; Updates separation/mark-all;
   summary builder; visit add and summary context.
4. **Access & communication (12):** patient code creation; clinician claim; clinician code creation;
   patient claim; access revoke; generic denial; worklist removal; FHIR closes immediately.
5. **Patient records / labs (7):** dedicated upload page/file control; sample upload becomes pending;
   newer pending lab does not fall back to older confirmed value; confirmation restores confirmed
   TSH; no stale badges after clearing updates.
6. **Clinic admin (7):** invite creates unverified staff; verify; suspend; reactivate; settings save.
7. **System admin (4):** add clinic; create linked clinic administrator; tab separation; no patient
   data.
8. **Responsive (2):** desktop Start check-in opens the in-page side sheet and closes back to
   Thyroid.

### Defects discovered and corrected during verification

1. **Newer pending lab vs older confirmed result:** after re-uploading the 28 Nov sample as
   unconfirmed, desktop `/thyroid` displayed the older confirmed Sept result as “Latest TSH” and
   hid the pending-review notice. Fixed with sample-date precedence; desktop row now shows `TSH
   report · Needs review — not confirmed · Review →`; pending attention is retained when it is
   not the in-row result.
2. **Message alert double counting:** Updates included `kind='message'` rows while Messages already
   counted unread replies. Updates queries/filter/mark-all now exclude message kinds; the ledger
   stays system/access/view/visit activity.
3. **Thread read scope:** clicking “Mark read” in one patient conversation cleared all conversations
   for that patient. Action now narrows by selected `clinicianId`, redirects back to the thread, and
   unit tests cover isolation.
4. **Clinician worklist desktop alignment:** CSS specificity kept `.pill` in column 1; corrected so
   patient, context, access, review pill and arrow align.
5. **Mobile discoverability:** clinician nav fourth tab clipped at 390px (tightened padding/font);
   system-admin tab labels shortened to Accounts / Onboarding / Configuration to fit 390px.
6. **System-admin 404 prefetch:** Next `<Link>` prefetching `/api/metrics` caused console 404 when
   metrics were unconfigured; probe/metrics links are now plain new-tab links.
7. **Landing stale image cache:** the Next image optimizer kept serving the old phone captures at
   the same URLs. New versioned landing assets forced the current Thyroid, Check-in and Shared
   access screens into the final capture.

### Visual evidence

42 clean viewport captures in `docs/design/screens/` covering public/auth, patient home at
320/390/768/1280, Grace pending-lab home, journal, records, dedicated lab upload/report, Prepare,
Visits, Add visit, preview, medications, check-in, settings, Care access/share/messages/updates,
clinician worklist/invite/messages/updates/record tabs/denied, clinic-admin tabs, system-admin
tabs, and status. Public landing phone images were recaptured at 2× from the current UI.

### Not covered / limits

- No screen-reader (VoiceOver/NVDA), physical-device, keyboard-only full-flow, or moderated
  usability study.
- Playwright flows are temporary verification scripts outside the repo; no checked-in E2E suite.
- React page components are verified through production build, route matrix and walkthrough; Vitest
  covers library logic.
- No per-notification read/unread toggle or pagination; history is bounded.
- No web push, external calendar sync or out-of-app inbox.
- External email/webhook delivery requires deployment configuration; otherwise in-app only.

## Follow-up navigation and page-composition pass — 2026-12-18

User feedback exposed two remaining problems after the route split:

1. **Sidebar active state:** `BottomTabs` treated every `/care/*` path as active Access, so
   Messages/Updates appeared to open the same page (Access stayed highlighted). The in-page Care
   tab bar also duplicated the desktop rail.
2. **Residual card stacks:** Shared access, Settings, Medications, Prepare, Visit summary, Lab
   detail, clinician Overview and some admin tabs still placed independent cards/forms vertically.

### Changes

- Route-accurate active state for all rail destinations; mobile Care parent remains only on
  phone/tablet; desktop in-page Care bar hidden; rail identity links to Profile; Thyroid remains
  active on Medications, Check-in and Start.
- One `.sheet` workspace per task: internal sections/dividers instead of stacked cards; pending
  records review inside the record sheet; next-visit context inside the Prepare builder; collapsed
  record-view ledger in Shared access; one sheet for Share access methods + active form; one sheet
  for Visits; one sheet for Medications; one sheet for Profile + Account; one sheet for Lab detail;
  one sheet for Visit summary; one sheet for clinician Overview with internal two-column grid;
  one sheet per admin tab.
- Updated public landing images to versioned `*-20261218.webp` assets.

### Automated / browser results

- `npm run check`: pass — 24 files / 147 tests; statements 86.62%, branches 72.68%, functions
  87.50%, lines 90.28%.
- `npm run build`: pass.
- Browser matrix (54 route instances × 320/390/768/900/1024/1280): **324 checks, 0 findings**.
- Interaction/permission walkthrough: **84/84 checks passed** on disposable copies; added checks:
  - desktop sidebar marks only Messages active on Messages;
  - desktop sidebar marks only Updates active on Updates;
  - desktop pages do not duplicate the rail with an in-page Care bar;
  - Access, Prepare, Medications and Profile each use one workspace (no `.card`, at most one `.sheet`);
  - Medications keeps Thyroid active; desktop rail identity links to Profile and is active there;
  - all 74 prior checks re-run, including pending-lab safety with a fresh uploaded Grace sample
    (the preserved working DB now has Grace's earlier sample confirmed).

### Not covered

Same limits as above: no screen-reader/physical-device test, no checked-in E2E suite, bounded
notification history, no web push/calendar integration.
