# ThyroCare UX architecture review

> **Historical.** Written before the December 2026 redesign. Current patterns: `design-system.md`; current screens: `screens/`.

Updated: 2026-12-17 · branch `design/task-first-experience`

## 1. Current UX assessment

| Area | What works | What is confusing / overloaded |
|---|---|---|
| Thyroid home (`/thyroid`) | One clear daily task: answer dose, check in, see confirmed TSH. Original identity retained. | Mobile bottom navigation hid Care/Prepare behind links on this page; desktop rail repeated the same Care links already pinned at the bottom of the panel. |
| Journal (`/journal`) | Focused chronological record of check-ins. | No issues that justify another navigation layer. Keep as-is. |
| Records (`/records`) | Tabs separate Medication, Vitals, Labs and Care history. | The Labs tab stacks reports, trend charts and an upload form on one screen. A single-purpose upload flow belongs on its own page. |
| Prepare (`/prepare`) | One-minute summary builder is the right primary task. | The page also contains upcoming visits, past visits, post-visit notes, an add-visit form and a shared-access summary. These are separate tasks sharing one scroll. |
| Shared access (`/prepare/share`) | Access model is strong and patient-controlled. | One page combines care team, grant editing, messages, reply form, view log, three nested invite methods, open codes and notifications. Users cannot tell whether it is about access, conversation or updates. |
| Clinician worklist (`/clinician`) | Patient list and review state are useful. | Claim-code, invite-patient, unclaimed codes and recent updates all live on the worklist. The main job (triage shared records) competes with secondary tools. |
| Clinician patient record (`/clinician/patients/[id]`) | Every required domain is present and permission-aware. | Seven cards stack in two columns: Overview, Check-ins, Labs, Medication, Messages, Visits, Notes. Message composer sits above the thread. No in-record navigation or filtered views. |
| Clinic administration | Staff verification and suspension are supported. | Staff list, invite form and clinic settings are three unrelated tasks stacked vertically. |
| System administration | Account totals, clinic onboarding, config and checks are present. | Same stacking problem; onboarding and configuration are separate jobs. |
| Communication | Durable notifications and a real per-clinician message thread exist in the schema. | Notification alerts, patient messages, read receipts and pending actions are visually mixed. There is no central activity history and no dedicated conversation page. |

Root problem: **the same card stack is used for overviews, lists, forms, conversations and administration**. The fix is not another visual layer; it is separating pages by purpose and using tabs/workflows for related subviews.

## 2. Revised information architecture

### Patient navigation

- **Phone tabs:** Thyroid · Journal · Records · Care · Account.
  - `Care` carries a badge for unread conversations plus unread non-message updates.
  - Account remains a single profile/session screen.
- **Desktop rail:** Thyroid, Journal, Records, then a CARE group: Shared access (`/care/access`), Messages (`/care/messages`), Updates (`/care/updates`), Prepare visit (`/prepare`). The rail footer carries the signed-in identity and sign out.
- **Care sub-navigation:** three tabs shared by the Care pages — Access · Messages · Updates — so switching is one tap and the user always knows which part of care they are in.

### Patient route map

| Route | Purpose | Pattern |
|---|---|---|
| `/thyroid` | Daily home | Immersive stage + single daily task panel |
| `/today` | Compatibility only | Redirect → `/thyroid` |
| `/journal` | Symptom history | Chronological ledger |
| `/records?tab=…` | Personal record by domain | Tabbed data sheet |
| `/records/labs/new` | Upload and extract a lab report | Dedicated single-task form |
| `/records/labs/[id]` | Review/correct one report | Dedicated detail page |
| `/care/access` | Who can see the record, scope, expiry, past access, view history | List + manage actions |
| `/care/access/new` | Grant access by clinician, create code, or enter code | Guided method chooser (`?method=`) with one form at a time |
| `/care/messages` | Conversation history and reply | Thread view + composer |
| `/care/updates` | Notification/activity centre | Filterable notification ledger |
| `/prepare` | Build and open visit summary | Summary builder + next-visit context |
| `/prepare/visits` | Upcoming/past visits and clinician notes | List with “Add visit” action |
| `/prepare/visits/new` | Schedule a visit | Dedicated single-task form |
| `/prepare/preview` | Printable visit summary | Document view |
| `/medications`, `/check-in`, `/settings`, `/start` | Focused tasks/account | One primary task each |

`/prepare/share` is kept as a redirect to `/care/access` so old links and stored notifications still resolve.

### Clinician navigation and routes

- Shared staff header: brand → Worklist, Messages (unread badge), Updates (unread badge), Invite / Claim, live state and sign out.
- `/clinician` — worklist only: filter All / Needs review, patient rows with condition, confirmed TSH (if lab scope), access expiry and review state. Primary actions go to `/clinician/invite`.
- `/clinician/messages` — inbox of shared patient conversations with unread count and latest reply.
- `/clinician/notifications` — clinician notification centre, mark read, deep links.
- `/clinician/invite` — dedicated Invite / Claim workflow with tabs and open-code management.
- `/clinician/patients/[id]?tab=…` — patient record with tabs: Overview · Check-ins · Labs · Medication · Messages · Visits · Notes. Header holds patient name, grant scope, expiry and request-renewal action.

### Administration

- `/clinic-admin?tab=staff|invite|clinic` — staff roster, invite form, clinic settings.
- `/system-admin?tab=accounts|onboarding|configuration` — role counts + checks, clinic/admin creation, environment configuration.

## 3. Role-based journeys

**Patient — daily maintenance.** “As a patient, I want to answer today’s dose and record symptoms without hunting, so my record stays current.” Login → `/thyroid` → answer dose inline → Start check-in → save → return to `/thyroid` toast → journal entry. Pending lab review appears once as a compact action without exposing an unconfirmed number.

**Patient — managing access.** “As a patient, I want to know who can see my record and change it safely.” Care tab → Access → see active clinicians, scope and expiry → Share access → choose one of three methods → return to Access with result toast → view history under Past access / Who has looked.

**Patient — conversations.** “As a patient, I want to read my clinician’s note and reply.” Care tab badge → Messages → select clinician thread → read → reply → see thread appended and confirmation toast. Updates remains a separate activity stream.

**Patient — preparing for a visit.** “As a patient, I want a one-page summary for my appointment.” Thyroid → Prepare visit → choose range/content → open printable summary. Visit dates and post-visit notes live under Visits; adding a visit is its own small form.

**Clinician — triage.** “As a clinician, I want to see which shared records need review.” Login → Worklist → filter Needs review → open patient → Overview → review domains through tabs → Mark reviewed → return/remain with state updated.

**Clinician — communicate and manage access.** “As a clinician, I want to reply or request renewal only where my grant allows.” Patient header shows scope/expiry → Request renewal if ending soon → Messages tab for thread/reply → Medication tab is amend form only with `amend`; otherwise read-only explanation. Revoked grant shows a generic denial and leaves worklist.

**Clinic administrator.** “As a clinic admin, I want to manage staff without touching patient data.” Login → Staff tab → verify registration / suspend / reactivate → Invite tab to add a clinician → Clinic tab to change settings. No patient names or FHIR access.

**System administrator.** “As a system admin, I want to onboard a clinic and inspect the deployment.” Accounts tab shows totals/checks → Onboarding tab creates clinic then clinic administrator → Configuration tab shows environment flags. No patient read access.

## 4. Page and feature restructuring

- **Split `/prepare/share`:** Access page (permission management + views), Messages page (communication), Updates page (notification centre), and Share-access workflow (three grant methods).
- **Split `/prepare`:** summary builder stays; visits move to `/prepare/visits`; add visit moves to `/prepare/visits/new`.
- **Split Records Labs:** report list and trends stay in `/records?tab=labs`; upload/extract moves to `/records/labs/new`.
- **Split clinician worklist:** worklist stays; claim/invite/open codes move to `/clinician/invite`; notifications move to `/clinician/notifications`; conversations get `/clinician/messages`.
- **Tab clinician patient record:** keep all clinical information, but show one domain at a time. Messages thread comes before composer; filters preserve their tab.
- **Tab admin pages:** one responsibility per view; forms are no longer stacked.
- **Keep cards only where they are objects or summaries:** active care grant, medication summary, record sheet, message thread, visit summary. Lists and workflows do not need a new card for every item.

## 5. Communication and activity architecture

| Concept | Meaning in ThyroCare | Where it lives |
|---|---|---|
| **Messages / inbox** | Actual two-way human conversation tied to a patient–clinician grant | Patient `/care/messages`; clinician `/clinician/messages` and patient record Messages tab |
| **Notifications / updates** | Durable system activity: grant created/renewed/revoked, expiry/renewal request, record viewed, visit scheduled/noted | Patient `/care/updates`; clinician `/clinician/notifications`; badges in navigation |
| **Pending actions** | Domain tasks needing a decision or completion | Contextual, not a generic inbox: pending lab confirmation on Thyroid/Records; review state on clinician worklist; unread replies in Messages; expiring grants on Access/patient header; upcoming visits on Prepare/Visits |

No new tables are required: `notifications`, `patient_messages`, `share_grants`, `appointments`, `lab_reports` and `audit_events` already model these separately. Message alerts are delivered out-of-band (email/webhook when configured) but excluded from the in-app Updates ledger so the same unread event is not counted twice; the conversation lives in Messages. Access events point to Access/Updates, and visit events to Visits.

## 6. Frontend feasibility

| Change | Feasibility | Constraint / note |
|---|---|---|
| Split Care/Messages/Updates, Prepare/Visits, Labs upload | High — existing reads/actions | New App Router pages and shared tabs; reuse existing server actions and redirect targets |
| Share-access method chooser | High — no schema change | `grantAccess`, `createInvite`, `claimInvite` already exist; only one form shown per method |
| Patient nav badges | High | Server layout can pass unread counts from existing `unreadMessages`, notifications and pending report queries into the client nav |
| Clinician shared header/messages inbox | Medium–high | Reuse active-grant list and `messagesForClinician`/`unreadForClinician`; no new API |
| Clinician record tabs | Medium | Convert one large server page into tab branches with the same queries/permissions; preserve filters via GET params |
| Notification centre | High | `notifications` already stores title/body/kind/link/read_at; add read query + map old links |
| Admin tabs | High | Existing forms/actions; add active tab param and redirect context |
| Per-notification read or pagination | Not in this pass | Updates marks all non-message rows read; history lists are bounded. Add only if usage volume requires |
| Real-time push | Existing SSE only | Keep `LiveUpdates`; no web push/email promised where no provider is configured |
| Backend/API changes | None required | All proposed views read existing tables and call existing server actions |

## 7. Implementation roadmap

**P0 — implemented and verified in this pass**
- Care split into Access / Messages / Updates with shared Care tabs and `/prepare/share` redirect.
- Dedicated Share-access workflow and Visit creation workflow; dedicated Lab upload page.
- Patient navigation: 5-tab mobile nav with Care badge; desktop Care group separated.
- Clinician staff nav, focused worklist, Invite/Claim page, Messages inbox, Notifications centre.
- Clinician patient record tabs (Overview, Check-ins, Labs, Medication, Messages, Visits, Notes) with in-context access/expiry.
- Clinic/system admin tabbed workspaces.
- Message read actions are per conversation; Updates excludes message alerts to avoid double badges.
- Redirects/revalidation updated for every new route and tab; `/prepare/share` and `/today` remain compatibility redirects.
- Newer unconfirmed lab results take visual precedence over older confirmed values on `/thyroid`; pending review is never silently replaced by stale data.
- Demo data and permission boundaries preserved.

**P1 — next, when usage warrants**
- Per-notification read/unread toggles and pagination for large histories.
- Richer multi-device message read state if clinical use demands more than the current read timestamp.
- Search and sorting on worklist beyond All / Needs review when patient volume grows.
- Saved filters or date presets on check-in/history views.

**Explicitly not doing:** adding a second dashboard, duplicating notifications into messages, moving clinical data behind extra clicks, or inventing backend features.

## 8. Implementation and verification record

- Automated: `npm run check` passed (24 test files / 147 tests; coverage thresholds met) and
  `npm run build` passed.
- Route matrix: 54 role-specific route instances across 320, 390, 768, 900, 1024 and 1280 px
  (324 checks) passed structural checks with zero findings.
- Interaction and permission walkthrough: 74/74 checks passed on disposable SQLite copies using
  the final production build. Coverage included patient dose/check-in/lab confirmation, direct and
  code-based sharing in both directions, two-way messages and per-thread read, revocation and FHIR
  denial, clinician read-only vs amend scope, clinic admin invite/verify/suspend/reactivate/settings,
  system admin clinic/admin onboarding, and the desktop check-in sheet.
- Defects caught by the walkthrough and fixed before the final build: an older confirmed TSH could
  replace a newer unconfirmed sample in the desktop home row; the in-app Updates ledger mixed
  message alerts into its unread count; marking one patient conversation read cleared every thread;
  desktop worklist rows mis-aligned the review pill; mobile clinician nav and system-admin tabs
  clipped their last item; API links in system admin triggered 404 prefetches.
- Clean screenshots: 42 captures in `docs/design/screens/`.
- Limits: ad hoc Playwright checks rather than checked-in E2E; no screen-reader, physical-device or
  clinician usability study; no per-row notification read or push provider added.

## 9. Follow-up pass — 2026-12-18: navigation truth and one workspace per task

Direct user feedback after the first pass: sidebar destinations appeared to open the same page, and
task pages still read as cards/forms stacked vertically.

**Navigation diagnosis and fix**

- Root cause confirmed in `BottomTabs`: `isCareActive('/care/access')` returned true for every
  `/care/*` path, so Access stayed highlighted on Messages and Updates. It now uses exact section
  matching: Access only on Access, Messages only on Messages, Updates only on Updates, Prepare only
  on Prepare.
- Desktop pages also repeated the rail's three Care destinations in an in-page `CareNav`. The
  desktop rail is now the single Care navigation; `CareNav` remains for phone/tablet where the
  bottom bar only has the Care parent tab.
- The desktop rail identity now links to Profile/settings (previously desktop had no visible route
  to settings); Thyroid stays active on Medications, Check-in and Start. Primary navigation pushes
  history instead of replacing it.
- Verified: on Messages only Messages is highlighted, on Updates only Updates, on Access only
  Access; desktop has no duplicate Care bar.

**Card/form stack reduction**

Every primary task screen now has one continuous `.sheet` workspace with internal section rules
instead of multiple independent cards:

- Shared access: one sheet for active grants, expiry/renew, past access, codes, and a collapsed
  view ledger.
- Care share + clinician invite: method chooser and the active form in one sheet.
- Prepare: next-visit context folded into the summary builder sheet (separate visit strip removed).
- Visits: Upcoming and Past sections in one sheet with one Add visit action.
- Medications and Profile: current schedule/edit and details/account sections in one sheet.
- Records: pending lab review moved into the record sheet; no attention card above it.
- Lab report and Visit summary: current values/files/corrections/history and summary sections each
  inside one sheet.
- Clinician Overview: Snapshot and Recent check-ins inside one sheet (two internal columns on
  desktop, one on phone); every clinician record tab uses a sheet.
- Clinic/system administration: one sheet per tab; account totals and operational checks share one
  sheet.

**Re-verification**

- `npm run check`: pass (24 files / 147 tests); `npm run build`: pass.
- Browser matrix: 324 checks, 0 structural findings.
- Updated walkthrough: **84/84 checks**, including sidebar active-state assertions, no duplicate
  desktop Care bar, and one-workspace (zero `.card`, at most one `.sheet`) assertions for Access,
  Prepare, Medications and Profile.
- 42 screenshots refreshed in `docs/design/screens/`; landing images cache-busted under
  `public/landing/*-20261218.webp`.
