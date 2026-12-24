# ThyroCare redesign audit

> **Historical.** Written before the December 2026 redesign. Current patterns: `design-system.md`; current screens: `screens/`.

Updated: 2026-12-17 · branch `design/task-first-experience`

## Direction

This pass is a **task-first information-architecture redesign** built on the original dark ThyroCare
identity: deep petrol canvas, apricot accent, luminous thyroid stage and consistent dark controls.
`/thyroid` remains the patient home; `/today` only redirects. The user complaint that pages were
“collections of cards, forms and sections stacked vertically” is addressed by separating
conversations, access, updates, visits, lab upload, clinician domains and admin jobs rather than
by applying another cosmetic layer.

## Route ledger

| Route | Final state | Key decisions |
|---|---|---|
| `/thyroid` | Patient home | Anatomy stage; dose response, Start check-in, confirmed TSH or pending-review action. A newer pending lab takes precedence over an older confirmed value. |
| `/today` | Redirect → `/thyroid` | Compatibility only; no second dashboard. |
| `/journal` | Check-in ledger | Chronological entries with severity dots and red-flag labels. |
| `/records?tab=…` | Tabbed record sheet | Medication, Vitals, Labs, Care history. Labs tab is reports + trends only; upload is a separate action/link. |
| `/records/labs/new` | Dedicated upload + extraction task | One visible themed file input, explanation, primary upload, demo sample shortcut. |
| `/records/labs/[id]` | Dedicated review/detail | Confirm extracted values only here; original files and versioned corrections remain. |
| `/care/access` | Shared access | Active grants as objects (clinician, clinic, role, scope, expiry), renew/role disclosure, confirmed End access, past access, open codes, view history. |
| `/care/access/new` | Share-access workflow | Method chooser: choose verified clinician / create code / enter code. One form at a time. |
| `/care/messages` | Patient conversations | Thread tabs per clinician, unread counts, thread before composer, per-thread Mark read, closed-grant read-only state. |
| `/care/updates` | Patient activity centre | All/Unread filters, mark all read, access/view/visit/system activity. Message alerts are excluded so unread counts do not double. |
| `/prepare/share` | Redirect → `/care/access` | Keeps old links and stored notice links valid. |
| `/prepare` | Visit-summary builder | Builder sheet plus compact next-visit strip; no visit forms or shared-access stack. |
| `/prepare/visits` | Visits list | Upcoming and past visits, clinician post-visit notes, Add a visit action. |
| `/prepare/visits/new` | Add-visit workflow | Date/time, optional granted clinician, optional note; date min and timezone helper. |
| `/prepare/preview` | Printable summary | Confirmed data only, appointment context, print media rules retained. |
| `/medications`, `/check-in`, `/settings`, `/start` | Focused tasks | Existing dark task flows retained; settings/account still one screen. |
| `/clinician` | Focused worklist | All / Needs review filter, verified state, patient rows (condition, confirmed TSH if scoped, access expiry, review state), Invite / claim CTA. |
| `/clinician/invite` | Invite / claim workflow | Choose Invite patient vs Claim patient code, one form at a time, unclaimed codes list. Verification restriction enforced. |
| `/clinician/messages` | Clinician conversation inbox | Active shared patients with last message and unread badge; opens record Messages tab. |
| `/clinician/notifications` | Clinician activity centre | All/Unread filter, mark all read; excludes message alerts and links to record tabs. |
| `/clinician/patients/[id]?tab=…` | Tabbed patient record | Overview, Check-ins, Labs, Medication, Messages, Visits, Private notes; one domain at a time. Header shows scope/expiry/progress/last reviewed and Mark reviewed / Request renewal. |
| `/clinic-admin?tab=staff|invite|clinic` | Tabbed clinic administration | Staff verification/suspension, invite form, clinic settings — one job per view. No patient data. |
| `/system-admin?tab=accounts|onboarding|configuration` | Tabbed system administration | Account totals + operational checks, two-step clinic onboarding, boot-time configuration. No patient data. |
| `/status`, `/`, `/sign-in`, auth | Public/support | Dark identity retained; landing phone images refreshed to the current UI. |

## Restructuring summary

- **Access vs Messages vs Updates:** three concepts with different actions, no longer one scroll.
- **Lists are lists:** worklist, inbox, activity, visits and staff roster use divided rows or one
  ledger container instead of one card per item.
- **Workflows are workflows:** share access, add visit, lab upload, clinician invite/claim and
  system clinic onboarding show one decision path at a time.
- **Record domains are tabs:** all clinician clinical information remains, but Overview gives the
  summary and each other domain is one click away; check-in filters stay in their tab.
- **Roles get role-specific shells:** patient rail/tabs, clinician staff header, admin tabs; cross-role
  routes redirect to the role’s home.

## Clinical accuracy

- `pendingResult(patientId, code)` isolates the newest unconfirmed current result. `/thyroid` now
  compares that sample date with `latestResult(...)`; a newer pending sample is shown as
  “Needs review — not confirmed” rather than silently falling back to an older confirmed TSH.
- Pending review appears once in the desktop TSH row (or as the attention action when it is not
  the latest row); the patient can open the report and confirm values. After confirmation the
  numeric result and `confirmed` state appear.
- Re-uploading a sample creates a new unconfirmed result version; old versions remain historical.
- Emergency check-in blocks saving until acknowledgement; the server re-screens.
- Dose edits open a confirmation dialog and wait for server persistence.
- Adherence counts explicit answers only; unanswered doses are not presented as misses.

## Permission boundaries verified

- Anonymous `/thyroid`, `/clinician`, `/clinic-admin`, `/system-admin` redirect to `/sign-in`.
- Patient cannot open clinician/admin workspaces; clinician cannot open clinic admin; clinic admin
  cannot open clinician worklist; system admin is redirected out of clinic admin.
- FHIR: clinician gets 403 for unshared patient and 200 for shared patient; revoking access causes
  immediate 403. Clinic admin and system admin get 403 on FHIR bundle endpoints.
- Admin pages contain no patient names or clinical values.
- Read-only grant (`summary + labs + original_files`) hides the medication form; `amend` exposes it.
- Revoked grant yields generic “Record not shared” with no patient data and removes the patient
  from the worklist.
- Clinic-admin invite creates unverified invited staff; verify activates; suspend/reactivate
  persists. Clinic settings save persists.
- System-admin onboarding creates a clinic and its clinic administrator.

## Browser and screenshot evidence

Production build on port 3100/3101 against disposable SQLite `.backup` copies (`TC_DB_PATH`,
`TC_UPLOADS_DIR`), Playwright Chromium.

- **Structural matrix:** 54 role route instances × viewports **320, 390, 768, 900, 1024, 1280** =
  **324 checks**, **0 findings** for horizontal overflow, duplicate IDs, missing image alt, unnamed
  visible controls, unlabeled visible fields, dark-canvas regression, HTTP errors, unexpected auth
  redirects, or console errors.
- **Interaction / permission walkthrough:** **74/74 checks passed** on the final build (see
  `docs/test-report.md` for categories).
- **Clean captures:** 42 images in `docs/design/screens/`:
  - Patient: `thyroid-320/390/768/1280`, `thyroid-grace-390/1280`, `journal-390`,
    `records-medication-390`, `records-labs-390`, `records-lab-upload-390`,
    `records-lab-report-320`, `prepare-390`, `prepare-visits-390`, `prepare-visit-new-390`,
    `prepare-preview-390`, `medications-320`, `checkin-390`, `settings-390`.
  - Care: `care-share-390`, `care-access-390/1280`, `care-messages-390`, `care-updates-390`.
  - Clinician: `clinician-worklist-390/1280`, `clinician-invite-390`, `clinician-messages-390`,
    `clinician-updates-390`, `clinician-record-overview-390/1280`,
    `clinician-record-medication-390`, `clinician-record-messages-390`,
    `clinician-record-denied-390`.
  - Admin/support/public: `clinic-admin-staff/invite/clinic-390`,
    `system-admin-accounts/onboarding/configuration-390`, `status-390`, `signin-390`,
    `landing-1280`.

## Defects found during this pass and fixed

1. Re-uploading a newer lab made `/thyroid` fall back to an older confirmed TSH on desktop while
   hiding pending review. Fixed by date-aware pending/confirmed precedence and retained review link.
2. In-app Updates counted message alerts while Messages also counted them, causing double badges.
   Message notification kinds are now excluded from Updates queries and mark-all-read.
3. `Mark read` in a patient conversation cleared every clinician thread. It now targets the selected
   conversation and redirects back to it.
4. Desktop clinician worklist row alignment placed the review pill and arrow in wrong columns;
   grid placement fixed.
5. Mobile clinician nav clipped the fourth tab at 390px; padding/font-size tightened.
6. System-admin tab labels overflowed at 390px; shortened to Accounts / Onboarding / Configuration.
7. `/api/health` and `/api/metrics` Next `<Link>` prefetches caused 404 console noise when metrics
   were unconfigured; these are now plain links opened in a new tab.
8. The landing page kept showing cached pre-redesign phone images because the asset URLs were
   unchanged; current captures now use versioned filenames (`*-20261217.webp`) and refreshed alt
   text.

## Known limits

- No screen-reader (VoiceOver/NVDA), physical-device test or moderated clinician/patient study.
- Browser verification is ad hoc Playwright tooling outside the repository, not a checked-in E2E
  suite; Vitest covers library logic, not React page rendering.
- No per-notification read toggles or pagination; activity lists are bounded.
- No web push, calendar sync, real-time collaborative editing or external message attachment model.
- External notification delivery depends on Resend/webhook configuration; otherwise updates stay
  in-app.
- The working database was preserved; destructive/browser mutations ran on disposable copies.

## Follow-up audit — 2026-12-18

- **Navigation:** fixed the active-state bug where Access stayed highlighted on Messages/Updates;
  hid duplicate in-page Care tabs on desktop because the rail is the single navigation; made the
  rail identity link to Profile/settings; kept Thyroid active on Medications, Check-in and Start.
- **Composition:** replaced remaining multi-card task pages with one `.sheet` workspace per page.
  Records pending review now lives inside the record sheet; Prepare next-visit context lives inside
  the builder sheet; shared access, share workflow, visits, medications, profile, lab detail, visit
  summary, clinician record tabs and admin tabs all consolidate to a single workspace.
- **Re-verification:** `npm run check` pass (24 files / 147 tests), `npm run build` pass; browser
  matrix 324 checks / 0 findings; interaction walkthrough **84/84**; 42 refreshed screenshots.
- **Landing:** updated phone images to current one-workspace UI under `*-20261218.webp` filenames
  to bypass the stale image optimizer cache.
