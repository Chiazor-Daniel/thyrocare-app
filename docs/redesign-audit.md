# ThyroCare design audit

Updated: 2026-12-17 · branch `design/task-first-experience`

## Direction

This pass keeps ThyroCare’s existing dark petrol identity and thyroid illustration, and improves
the system around them: richer layered gradients, consistent dark glass cards, stronger button
hierarchy and fully themed inputs/selects/textareas. The previous white/Nord-style pass was
superseded before this revision; `/today` is no longer a dashboard and redirects to `/thyroid`.

## Route ledger

| Route | Final state | Key decisions |
|---|---|---|
| `/thyroid` | **Patient home** | Luminous anatomy stage; right panel on tablet/desktop; floating glass task card on phone. Dose status/buttons, confirmed vs pending TSH, one check-in CTA, Care and Prepare links. Desktop care links anchored bottom. |
| `/today` | Compatibility redirect → `/thyroid` | Prevents stale links breaking; no separate dashboard surface. |
| `/journal` | Restyled dark ledger | Dated entries, severity dots, note quotes and urgent flags on shared tokens. |
| `/records` | Restyled dark sheet | One continuous sheet with Medication / Vitals / Labs / Care history tabs; stacked labelled lab blocks on phones; pending review visible. |
| `/records/labs/[id]` | Restyled dark detail | Confirmed/review status, original file digest, correction disclosures; confirm action only for unconfirmed values. |
| `/prepare` | Restyled dark visit slip | Period/content selection; “Visit summary” wording. |
| `/prepare/preview` | Restyled printable summary | Confirmed results only; print media removes app chrome and uses white paper. |
| `/prepare/share` | Simplified care team | Active grant primary; expired/revoked history collapsed under “Past access”; End access only for active; messages and invite flows retained. |
| `/medications` | Restyled form + narrow-screen fix | Current schedule summary; disclosure contains fully themed fields/selects; dose times stack cleanly at 320 px. |
| `/check-in` | Restyled dark wizard | Symptom chips, severity buttons, review and red-flag gate; desktop opens the same wizard in a dark side sheet. |
| `/settings`, `/start` | Restyled | Profile/account and getting-started flows on shared dark controls; back links return to Thyroid. |
| `/clinician` | Restyled worklist | Dark cards, verification/scope labels, collapsible claim/invite forms, recent updates. |
| `/clinician/patients/[id]` | Restyled + responsive fixes | Two-column desktop record; phone single column; readable filters (1 col at 320, 2×2 from 600); accessible message/note labels; read-only copy without `amend`; amend form only with scope. |
| `/clinic-admin`, `/system-admin`, `/status` | Restyled | Consistent dark cards/forms; staff rows wrap at 320 px; no patient-data access retained. |
| `/`, `/sign-in`, auth | Restyled | Dark editorial landing; phone frames show newly captured dark Thyroid home, Check-in and Shared access; themed login/register controls. |

## Clinical accuracy

- `pendingResult(patientId, code)` in `lib/queries.ts` isolates the latest current unconfirmed
  result. `latestResult(...)` stays confirmed-only.
- `/thyroid` never shows an unconfirmed numeric value as “Latest TSH”. Grace’s extracted TSH is
  represented as “TSH report · Needs review — not confirmed · Review →”, with a phone-only compact
  review action. Confirming values on a disposable copy makes TSH 3.2 mIU/L (reference 0.4–4.0)
  appear as confirmed in the home row (text) and in Records.
- Emergency check-in blocks save until acknowledgement; saved entry carries the emergency flag.
- Adherence excludes unanswered doses; copy states no answer is not counted as a miss.

## Permission boundaries verified (disposable copies)

- Patient / clinician / clinic-admin / system-admin role guards redirect to their homes; anonymous
  protected routes go to `/sign-in`.
- Clinician has FHIR `Patient/2` access for an active grant and 403 for unshared `Patient/1`
  (no identity leak).
- Clinic and system admins get 403 on patient FHIR endpoints and cannot open clinical worklists.
- Summary + labs + original files grant renders the read-only medication copy and omits amend.
- Adding `amend` in the disposable copy reveals the amend form; fits 320 px.
- Revoking Grace’s access makes `/clinician/patients/2` show generic “Record not shared” and removes
  Grace from the worklist.
- Dose editing waits for server confirmation, so a quick second interaction cannot bypass the
  overwrite dialog.

## Browser / screenshot evidence

Production build, Playwright Chromium on a disposable SQLite `.backup` copy. Clean captures live in
`docs/design-review/` (27 images):

- Home/Thyroid: `thyroid-320.png`, `thyroid-390.png`, `thyroid-768.png`, `thyroid-1280.png`,
  `thyroid-grace-390.png`, `thyroid-grace-1280.png`
- Forms/record: `records-medication-390.png`, `records-labs-390.png`, `records-review-390.png`,
  `lab-report-320.png`, `prepare-390.png`, `care-team-390.png`, `care-team-1280.png`,
  `checkin-390.png`, `medications-320.png`, `medications-form-390.png`, `settings-390.png`,
  `journal-390.png`
- Clinician/admin: `clinician-390.png`, `clinician-1280.png`, `clinician-record-390.png`,
  `clinician-record-1280.png`, `clinician-denied-390.png`, `clinic-admin-390.png`,
  `system-admin-390.png`
- Public: `landing-1280.png`, `signin-390.png`

Structural browser matrix: 40 route instances × 6 widths (320, 390, 768, 900, 1024, 1280) =
**240 combinations**, plus the `/today` redirect separately. Result: **0** horizontal-overflow,
duplicate-ID, missing-alt, unnamed-visible-control, unlabeled-visible-field or console-error
findings. Visual judgement comes from the captured screens.

## Known limits

- No screen-reader walkthrough (VoiceOver/NVDA), physical-device test or moderated usability study.
- Browser checks are ad hoc Playwright runs, not a checked-in E2E suite. Vitest covers library
  logic, not React rendering.
- Admin staff verification, suspension/reactivation and clinic-edit submissions were not clicked
  after restyling; their layouts and access boundaries were verified.
- No 200% text-resize simulation was rerun; phone matrix includes 320 px.
- The 3000 demo server uses the preserved working database; destructive checks ran on copies.
