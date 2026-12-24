# ThyroCare design handoff

> **Historical.** Written before the December 2026 redesign. Current patterns: `design-system.md`; current screens: `screens/`.

Updated: 2026-12-18 · branch `design/task-first-experience` · baseline `4c232ac`

## Direction

The product keeps the **original dark ThyroCare identity** — petrol canvas, layered gradients,
apricot accent, luminous thyroid stage — and improves the information architecture around it.
`/thyroid` is the patient home. `/today` only redirects. There is no second dashboard and no
white-theme fallback.

The core change in this pass is **one purpose per page**:

- **Care is three destinations, not one stack:** Shared access (`/care/access`), Messages
  (`/care/messages`) and Updates (`/care/updates`). On phone/tablet a shared Care tab bar switches
  between them; on desktop the rail's Care group is the single navigation (the in-page Care bar is
  hidden there, and only the current destination is highlighted). `/prepare/share` remains a
  compatibility redirect.
- **Share access is a workflow:** `/care/access/new` lets the patient choose one method — verified
  clinician, create code, enter code — and shows one form at a time.
- **Prepare is a builder again:** `/prepare` builds the visit summary; visits moved to
  `/prepare/visits` and adding a visit to `/prepare/visits/new`.
- **Lab upload is its own task:** `/records/labs/new`; the Labs tab is a report list and trends.
- **Clinician work is separated:** Worklist (`/clinician`), Messages (`/clinician/messages`),
  Updates (`/clinician/notifications`), and Invite / claim (`/clinician/invite`). A patient record
  (`/clinician/patients/[id]`) is a tabbed workspace: Overview, Check-ins, Labs, Medication,
  Messages, Visits, Private notes.
- **Administration is tabbed:** `/clinic-admin?tab=staff|invite|clinic` and
  `/system-admin?tab=accounts|onboarding|configuration`.

Patient phone navigation is **Thyroid · Journal · Records · Care · Account**. The desktop rail
keeps Thyroid / Journal / Records and adds a Care group: Access, Messages, Updates, Prepare visit;
its footer identity is a Profile link. Thyroid stays active on its task subpages (medications,
check-in, start). Clinicians share one staff header and navigation.

## One workspace per task

The follow-up pass removes the remaining “cards and forms stacked on top of each other” feeling:
each task now has one continuous sheet/workspace with internal sections and dividers rather than
multiple floating cards.

- **Shared access** is one sheet: active grants, expiry/renew controls, past access, open codes and
  a collapsed record-view ledger.
- **Prepare** is one sheet: next-visit context sits inside the builder, not in a separate strip;
  **Visits** is one sheet with Upcoming and Past sections.
- **Medications** is one sheet with the schedule summary and a single Change schedule disclosure.
- **Profile** is one sheet with Your details and Account sections.
- **Records**, **Lab report**, **Visit summary**, **Clinician patient record**, **Clinic admin** and
  **System admin** tabs each use one sheet with clear sections instead of stacked cards.
- **Care sharing / clinician invite** place the method chooser and the active form inside the same
  sheet.
- **Worklist / messages / updates** remain single continuous row surfaces; no per-item cards.

## Implemented surfaces

- **Shared patterns:** `CareNav`, `ClinicianNav`, `ClinicianHeader`, bottom-tab badges, page tabs,
  list toolbars, ledger/list rows (worklist, messages, activity, visits), workflow cards, method
  chooser, themed file input, conversation thread, read-only/amend scope states.
- **Patient:** `/care/access`, `/care/access/new`, `/care/messages`, `/care/updates`,
  `/prepare/visits`, `/prepare/visits/new`, `/records/labs/new`; updated `/thyroid`, `/records`,
  `/prepare`, `/prepare/preview`, `/prepare/share` redirect.
- **Clinician:** `/clinician`, `/clinician/invite`, `/clinician/messages`,
  `/clinician/notifications`, rewritten `/clinician/patients/[id]?tab=…`.
- **Admin:** rewritten `/clinic-admin` and `/system-admin` tabbed workspaces. All action redirects
  and revalidations target their tab context.
- **Clinical safety:** newer unconfirmed lab values never fall back visually to an older confirmed
  TSH on desktop; the pending report is shown as “Needs review — not confirmed” with a review link.
  Confirmed-only latest results, emergency check-in acknowledgement, dose overwrite confirmation,
  and access/amend scope checks remain.
- **Communication:** Messages contains threads and per-conversation read actions. Updates contains
  access, record-view, visit and system activity; message alerts are excluded from in-app Updates
  so badges do not double-count them. External delivery via Resend/webhook is unchanged when
  configured.
- **Public:** refreshed dark landing phone images (`public/landing/*-20261218.webp`, cache-busted)
  and alt copy matching the current Thyroid, Check-in and Shared access screens.

## Verification snapshot (final build)

- `npm run check`: pass — typegen, typecheck, ESLint, **24 files / 147 tests**; coverage thresholds
  pass (statements 86.62%, branches 72.68%, functions 87.50%, lines 90.28%).
- `npm run build`: pass; all app and API routes build.
- Browser matrix: **54 route instances × 6 widths (320, 390, 768, 900, 1024, 1280) = 324 checks**,
  zero structural findings (overflow, duplicate IDs, missing alt, unnamed visible controls,
  unlabeled fields, dark-canvas regression, console errors).
- Interaction / permission walkthrough: **84/84 checks passed** on disposable SQLite `.backup`
  copies with the final production build. It exercised patient, clinician, clinic-admin and
  system-admin journeys, two-way messaging, code handshakes in both directions, scope enforcement,
  revocation, admin verification/suspension/settings, and the clinical safety paths.
- Follow-up verification on 2026-12-18: sidebar active-state regression fixed (only the visited
  destination is highlighted); desktop duplicate Care tab bar removed; one-workspace assertions
  added for Access, Prepare, Medications and Profile; all matrix and walkthrough checks re-run.
- Screenshots: **42 clean captures** in `docs/design/screens/` (refreshed for the one-workspace
  layout).
- Working database preserved. No `demo:reset`; destructive checks ran only on disposable copies.

## Known limits

- No screen-reader (VoiceOver/NVDA), physical-device or moderated usability study.
- Browser checks are ad hoc Playwright runs, not a checked-in E2E suite; Vitest covers library logic,
  not React page rendering. The QA scripts for this pass live outside the repository.
- Updates uses mark-all-read (with message kinds excluded); per-notification read toggles and
  pagination are left for usage-driven follow-up.
- External email/webhook delivery still requires provider configuration; in installs without it,
  updates remain in-app and are labelled as such.
- Real-time updates use the existing SSE stream plus polling fallback; no web push or email inbox
  is promised.
- Clinic admin destructive submits were exercised on the disposable copy (invite, verify, suspend,
  reactivate, clinic timezone save); production data was not touched.
- Further polish should build on this task-first IA and dark identity — do not recombine Access,
  Messages and Updates into one page or add a second home dashboard.
