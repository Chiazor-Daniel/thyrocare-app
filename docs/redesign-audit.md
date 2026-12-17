# ThyroCare redesign audit

Updated: 2026-12-17 · branch `design/task-first-experience`

## Direction and scope

The redesign replaces the earlier stacked dark dashboard with a light, Nord-inspired clinical
system that keeps ThyroCare's apricot accent, petrol/thyroid illustration and brand mark. It was
built on the post-revert baseline (`4c232ac`) so no rejected redesign code was restored from the
backup branch.

Scope: shared shell and visual system, patient Today/home split, all patient record/care/settings
routes, clinician worklist and shared record, admin/status pages, public landing and sign-in, and
new rendered landing previews.

## Route ledger

| Route | State after this pass | Key decisions |
|---|---|---|
| `/today` | New task-first patient home | Greeting/date; one check-in card; today's medication answer; conditional “On your record”; thyroid link; latest **confirmed** lab; care links. No duplicate dashboard cards. |
| `/thyroid` | Retained as focused anatomy route | Luminous video stage stays dark inside the light shell; brand link returns to Today; Today tab remains active; desktop panel order fixed so care links sit at the bottom. |
| `/journal` | Restyled | Dated ledger with light typography, severity dots and readable flags. |
| `/records` | Restyled | One white record sheet; medication, vitals, labs, care history tabs; labelled stacked lab table on phones; pending-review callout; explicit confirmed vs review labels. |
| `/records/labs/[id]` | Restyled | Confirmed/unconfirmed pills, original file digest, correction disclosures; confirm action available only for unconfirmed values. |
| `/prepare` | Restyled | Single visit-summary slip with period and inclusion choices; “Visit summary” wording. |
| `/prepare/preview` | Restyled | Printable white summary; print media hides tabs/actions; confirmed labs only. |
| `/prepare/share` | Recomposed | Active grant stays primary; past/revoked/expired grants collapse under “Past access”; “End access” only on active grants; messages, view ledger and invitation flows remain. |
| `/medications` | Restyled + narrow-screen fix | Current schedule summary; edit form inside disclosure; time fields stack at 320 px. |
| `/check-in` | Restyled | Light wizard with progress, symptom chips, severity controls, review and red-flag gate. Desktop Today opens the same wizard in a light side sheet. |
| `/settings`, `/start` | Restyled | Profile, account, getting-started and empty-state surfaces follow shared light tokens; back labels say Today. |
| `/clinician` | Restyled | White worklist card + compact disclosure column; verification and scope remain visible. |
| `/clinician/patients/[id]` | Restyled + responsive fix | Two-column desktop record, single-column phone; filter grid fits 320 px; accessible labels on message/note text areas; read-only copy when `amend` is absent; amend form appears only with scope. |
| `/clinic-admin`, `/system-admin`, `/status` | Restyled | Light cards/forms consistent with the patient system; staff rows wrap at 320 px; admin roles retain no patient-data access. |
| `/`, `/sign-in`, auth pages | Restyled | Light public landing; phone frames show newly captured Today, Check-in and Shared access screens; links use accessible accent-text contrast. |

## Clinical accuracy

- Added `pendingResult(patientId, code)` in `lib/queries.ts`: returns the latest current lab result
  whose `confirmed_at` is null.
- Today and Thyroid use `latestResult(...)` (confirmed-only) for “Latest lab” and `pendingResult`
  separately only for the “Review lab values” action. An extracted, unconfirmed TSH cannot appear
  as a latest confirmed value.
- Verified as Grace: Today showed “No confirmed lab values yet” plus “Review lab values”; Records
  showed “Needs review”; the clinician overview showed “No confirmed result” while the lab card
  labelled the extracted table unconfirmed. Confirming values on a disposable copy moved them into
  Today as patient-confirmed TSH 3.2 mIU/L with reference 0.4–4.0.
- Red-flag check-in: emergency card blocks save until acknowledgement; saved entry carries an
  emergency flag in Journal. The app does not contact emergency services or a clinician.
- Adherence copy continues to state unanswered doses are not counted as missed.

## Permissions and interaction boundaries

Verified on disposable database copies (the working database was not mutated):

- Patient, clinician, clinic-admin and system-admin route guards redirect to each role's home;
  anonymous protected routes redirect to `/sign-in`.
- Clinician can read `/api/fhir/Patient/2` for an active shared grant and receives 403 for patient 1.
- Clinic/system admins receive 403 on patient FHIR endpoints and cannot open clinical worklists.
- Summary + labs + files grant shows the read-only medication message and no amend form.
- Adding `amend` in the copy reveals the clinician amend form; it fits 320 px.
- Clinician opening a patient after revocation gets a generic “Record not shared” page (no name or
  values) and the patient disappears from the worklist.
- Dose editing now waits for the server action before becoming editable again, preventing a fast
  edit from bypassing the confirmation dialog; confirmed replacement closes the dialog and persists.
- Check-in save, emergency acknowledgement gate, history filter, profile save, lab confirmation,
  desktop check-in sheet and sign-in/demo flow were exercised in production build.

## Browser and screenshot evidence

Production build, Playwright Chromium. A disposable copy was made with SQLite `.backup`; destructive
interaction checks ran only there. Clean viewport captures are in `docs/design-review/`:

- Today: `today-320.png`, `today-390.png`, `today-768.png`, `today-1280.png`,
  `today-grace-390.png`, `today-grace-record-390.png`
- Patient: `journal-390.png`, `records-medication-390.png`, `records-labs-390.png`,
  `records-review-390.png`, `lab-report-320.png`, `prepare-390.png`, `checkin-390.png`,
  `care-team-390.png`, `care-team-1280.png`, `medications-320.png`, `thyroid-390.png`,
  `thyroid-1280.png`
- Clinician/admin: `clinician-390.png`, `clinician-1280.png`, `clinician-record-390.png`,
  `clinician-record-1280.png`, `clinician-denied-390.png`, `clinic-admin-390.png`,
  `system-admin-390.png`
- Public: `landing-1280.png`, `signin-390.png`

The matrix at 320, 390, 768, 900, 1024 and 1280 px covered 42 route instances × 6 widths = **252**
page/viewport combinations. Automated checks found **zero** horizontal overflow, duplicate IDs,
missing image alt text, unnamed visible controls, unlabeled visible form fields, or console errors.
These are structural checks; visual judgement comes from inspecting the captured screens.

## Known limits

- No screen-reader walkthrough (VoiceOver/NVDA), physical-device test, or moderated usability study
  was performed. Keyboard focus, reduced motion and print media were checked in Chromium.
- Browser checks are ad hoc Playwright scripts, not a checked-in E2E suite. Vitest covers library
  logic (`npm run check`: 24 files, 144 tests), not React page rendering.
- Admin staff verification, suspension/reactivation and clinic-editing submits were not clicked
  through after the restyle; their pages and permission boundaries were reviewed and audited.
- `/clinic-admin` and `/system-admin` have phone and desktop structural coverage; clean committed
  screenshots focus on phone for these secondary operational surfaces.
- Demo account data remains synthetic; the extractor is a fixed fixture. The working database was
  preserved (including non-demo accounts) rather than reset.
