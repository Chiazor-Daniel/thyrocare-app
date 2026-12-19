# ThyroCare design system

Updated: 2026-12-18 · task-first IA restructure on the existing dark identity.

Direction: **deep petrol clinical identity, refined** around a task-first information architecture.
The thyroid stage remains the patient home; `/today` redirects to `/thyroid`. The system keeps
layered gradients, consistent dark glass cards, a single warm apricot accent and fully themed
controls. It does **not** use a white/Nord theme or a second dashboard.

## Identity and tokens (`app/globals.css`)

| Token | Value | Use |
|---|---|---|
| `--petrol` / `--petrol-deep` | `#062733` / `#041b24` | Deep brand and page base |
| `--surface` / `--surface-2` / `--surface-3` | `#0f3542` / `#0a2c38` / `#164957` | Cards, insets, raised surfaces |
| `--text` / `--text-2` | `#f4f8fa` / `#d6e6ea` | Primary and secondary ink |
| `--muted` / `--muted-2` | `#a9c6cf` / `#86a7b2` | Supporting copy and metadata |
| `--apricot` / `--apricot-bright` | `#ffad71` / `#ffc48f` | Primary action fill, focus warmth, active tab, chart accent |
| `--apricot-ink` | `#3a1d0b` | Text on apricot buttons |
| `--accent-soft` / `--accent-line` | `rgba(255,173,113,.12)` / `.38` | Active states and warm borders |
| `--line` / `--line-strong` | `rgba(244,248,250,.11)` / `.22` | Dividers and controls |
| `--taken`, `--missed`, `--delayed`, `--skipped` | `#9fe8c8`, `#ffb4b4`, `#ffc79b`, `#c9dde3` | Dose / clinical states, with tinted backgrounds |
| `--focus` | `#ffb784` | 2px keyboard focus outline |
| `--card-grad` / `--shadow-card` | subtle white + apricot sheen / inset highlight + deep shadow | Consistent dark surface depth |

Canvas: fixed layered radial gradients — apricot glow upper-left, teal glow upper-right, cool petrol
lift from the bottom over a diagonal deep-petrol gradient. `/thyroid` keeps the luminous thyroid
video as its focal identity.

## Typography and layout

- **Plus Jakarta Sans** (400/500/600/700); tight display tracking, 16px / 1.45 body copy.
- **Phone:** 640px shell max-width; sticky bottom navigation is **Thyroid · Journal · Records ·
  Care · Account**. Care aggregates unread Messages + Updates badges.
- **Desktop (≥900px):** the navigation becomes a 232px left rail. Primary items are Thyroid,
  Journal, Records; a **Care** group holds Access, Messages, Updates and Prepare visit. The rail
  footer carries identity + sign out. The identity block links to Profile/settings. The mobile-only
  Care item is hidden.
- **Tablet:** remains on the phone-style shell with the 768px-wide Thyroid anatomy stage; dense
  clinician/admin workspaces use responsive single-column layouts until the desktop rail appears.
- **Reading pages:** 640–680px column for care, prepare, settings and admin.
- **Record/worklist pages:** up to 1080px; clinician Overview uses two columns only at ≥900px.
- **Record header:** patient name, grant scope, expiry progress, last-reviewed copy and actions
  live above the record tabs rather than inside a card stack.

## Navigation and page patterns

- **Care tabs (`CareNav`):** Access · Messages · Updates, with per-destination unread counts.
  Used on phone/tablet care pages, including the share-access workflow. Hidden at desktop width
  because the rail already provides the same three destinations — no duplicate tab bar.
- **Route-accurate active state:** only the visited destination is highlighted. Messages/Updates no
  longer leave Access active; Thyroid remains active on Medications, Check-in and Start; the
  desktop rail identity links to Profile and highlights there.
- **One workspace per task:** a page's primary job lives in one continuous `.sheet` with internal
  sections separated by rules, not multiple floating cards. Shared access, Prepare, Visits,
  Medications, Profile, Records, Lab report, Visit summary, clinician record tabs and both admin
  workspaces follow this pattern. Contextual secondary material (next visit, past access, record
  views, schedule edit, original files, version history) is nested inside that sheet.
- **Clinician header + nav (`ClinicianHeader`, `ClinicianNav`):** shared staff chrome with live
  state and Worklist · Messages · Updates · Invite / claim. Worklist stays active while viewing a
  patient record.
- **In-page tabs (`record-tabs`):** underlined, horizontally scrollable on narrow screens. Used
  for the seven clinician patient-record domains, clinic-admin staff/invite/settings, and
  system-admin accounts/onboarding/configuration. Labels stay short enough that all tabs fit at
  390px for admins; the seven record tabs intentionally scroll.
- **Filter control (`filter-tabs`):** compact segmented control with counts, not a stack of
  loose buttons. Used for All / Needs review and All / Unread.
- **Worklist / inbox / activity ledgers:** one container with divided scannable rows, not a card
  per item. Desktop worklist exposes Patient, Record context, Access, Review columns; phone rows
  stack those fields beside a single arrow.
- **Choose-one workflows (`method-list`):** Access -> one of three connection methods, or
  clinician Invite / Claim -> one method at a time. The active method has a warm inset marker and
  one form below it.
- **Admin workflows (`workflow-step`):** numbered two-step onboarding and single-purpose forms;
  no unrelated forms on the same view.
- **Forms:** one primary action per view in `.form-actions`; secondary/ghost cancel sits beside
  it. Validation/errors use the red toast; success uses the green-tinted toast. Required fields
  use semantic labels, not placeholders.

## Components

- **Surfaces (`sheet`, `card`, `id-card`, `how-card`):** task pages use one `.sheet` as their
  workspace; `.card` remains for landing/setup objects and exceptional summaries, not as the
  default wrapper for every section. Lists use one shared row container instead of per-item cards.
- **Buttons:** primary is an apricot gradient with inner highlight; secondary is a dark glass
  gradient; ghost stays quiet; danger is tinted red. Minimum touch height is 44px (primary CTA
  52px).
- **All form controls:** recessed dark gradient surface, 12px radius, dark `color-scheme`, apricot
  caret and warm focus ring. Selects use a custom chevron. File uploads use a styled native file
  input (`file-picker`) so the chosen filename stays visible and the input remains keyboard- and
  screen-reader-accessible.
- **Messages (`conversation`, `thread`, `message`):** thread appears before composer; outgoing
  messages align right with warm tint, incoming align left; meta line shows author, time and
  read/sent state in words. `Mark N read` applies only to the selected thread. Closed grants keep
  history readable and replace the composer with a clear “Replies are closed” note.
- **Activity ledger (`activity-list`, `activity-row`):** category label, timestamp, title, body and
  a directional arrow; unread rows use a lit apricot dot and `New` pill. Message alerts do not
  enter this in-app ledger.
- **Grants (`grant`):** clinician name and clinic, role, scope, expiry and remaining-time meter
  are one object; role/renew forms sit in a disclosure; End access is a confirmed danger action.
- **Visits (`visit-strip`, `visit-row`):** next-visit strip on Prepare, visit rows on Visits,
  post-visit clinician notes as quoted blocks.
- **Data sheets / labs:** Records is one continuous dark sheet; tables become labelled stacked
  blocks on phones. Confirmed/pending states are stated in words and colour.
- **States:** loading skeletons, empty-state blocks with a next action, inline status toasts,
  disabled/pending buttons, and role-denied screens that reveal no patient identity.

## Clinical and permission rules encoded in UI

1. **Confirmed vs pending labs.** An unconfirmed extracted value is never shown as the latest
   numeric result. If a newer sample is pending, `/thyroid` shows `TSH report · Needs review — not
   confirmed · Review →` even if an older confirmed result exists. Confirmed older data is not
   mislabelled as latest.
2. **Dose honesty.** First dose answers record immediately; changing an answer opens a confirmation
   dialog and waits for the server result. Unanswered doses remain “No response” and are excluded
   from adherence.
3. **Emergency check-ins.** Emergency symptoms stop the review step until the patient acknowledges
   the advice; the server re-screens and flags the saved entry.
4. **Scope is visible.** Clinician record header lists the shared scope. Medication is read-only
   without `amend`; original files require `original_files`; labs require `labs`. Revocation makes
   the record a generic “Record not shared” screen and removes the worklist row.
5. **No patient data in admin roles.** Admin tabs show staff/account/config data only, never patient
   names or clinical values.

## Do / don't

- **Do** keep the deep petrol canvas, luminous thyroid stage and apricot accent.
- **Do** give each page one job and one primary action; split communication, access and updates.
- **Do** use list rows/tabs/ledgers for collections and reserve cards for objects or bounded tasks.
- **Don't** recombine Access, Messages and Updates into one page or add a second dashboard.
- **Don't** hide a newer pending lab behind an older confirmed value.
- **Don't** return to a white theme, default browser controls, or stacks of unrelated cards.
