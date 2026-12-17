# ThyroCare design system

Updated: 2026-12-17. Direction: **deep petrol clinical identity, refined** — the existing
ThyroCare look with clearer hierarchy, richer background depth, consistent cards/buttons and
fully styled form controls. **The Thyroid screen is the patient home.** `/today` redirects to
`/thyroid`; there is no separate dashboard.

## Identity and tokens (`app/globals.css`)

| Token | Value | Use |
|---|---|---|
| `--petrol` / `--petrol-deep` | `#062733` / `#041b24` | Deep brand and page base |
| `--surface` / `--surface-2` / `--surface-3` | `#0f3542` / `#0a2c38` / `#164957` | Cards, insets, raised surfaces |
| `--text` / `--text-2` | `#f4f8fa` / `#d6e6ea` | Primary and secondary ink |
| `--muted` / `--muted-2` | `#a9c6cf` / `#86a7b2` | Supporting copy and metadata |
| `--apricot` / `--apricot-bright` | `#ffad71` / `#ffc48f` | Primary action fill, focus warmth, chart accent |
| `--apricot-ink` | `#3a1d0b` | Text on apricot buttons |
| `--accent-soft` / `--accent-line` | `rgba(255,173,113,.12)` / `.38` | Active states and warm borders |
| `--line` / `--line-strong` | `rgba(244,248,250,.11)` / `.22` | Dividers and controls |
| `--taken`, `--missed`, `--delayed`, `--skipped` | `#9fe8c8`, `#ffb4b4`, `#ffc79b`, `#c9dde3` | Dose / clinical states, with tinted backgrounds |
| `--focus` | `#ffb784` | 2 px keyboard focus outline |
| `--card-grad` | multi-stop white + apricot highlight | Subtle top-left sheen on dark cards |
| `--shadow-card` | inset highlight + deep soft shadow | Consistent card depth |

Canvas: fixed layered radial gradients — apricot glow upper-left, teal glow upper-right, cool
petrol lift from the bottom, over a deep diagonal gradient. It carries the warm-medical mood
without decorative illustration clutter. The `/thyroid` stage keeps the luminous blue/paprika
anatomy video as the focal identity.

## Typography and layout

- **Plus Jakarta Sans** (400/500/600/700); display headings 700–750 weight, tight tracking;
  body 16px / 1.45.
- Phone: 640px shell max-width; sticky dark glass bottom tabs (`Thyroid`, `Journal`, `Records`,
  `Account`). Care team and Prepare visit are available in the Thyroid card and the rail.
- Desktop (≥900px): the same tabs become a 232px dark glass rail with the signed-in user footer;
  page content uses 680px reading columns or 1080px record/worklist columns.
- Tablet/desktop Thyroid: floating anatomy stage on the left, 34vw panel on the right with
  today’s dose, confirmed/pending TSH, Start check-in, and “Your care” anchored at the bottom.
- Phone Thyroid: anatomy fills the stage; the bottom glass card carries medicine, dose answer
  buttons, Start check-in, a compact pending-lab action when needed, and Care / Prepare links.

## Components

- **Cards (`card`, `sheet`, `how-card`, `id-card`, `start-steps li`)** use the shared sheen
  gradient, thin lit border, 18px radius and deep shadow. `attention-card` uses the warm accent
  tint. No white cards, glassmorphism stacks or unrelated hues.
- **Buttons:** primary is a warm apricot gradient with an inner highlight and glow; secondary is
  a dark glass gradient with lit border; ghost is quiet until hover; danger is tinted red; all
  keep 44–52px touch targets and white/apricot focus treatment.
- **Forms:** every `input`, `select`, `textarea` shares a recessed dark gradient surface, 12px
  radius, inset shadow, dark `color-scheme`, apricot caret and 3px warm focus ring. `select`
  gets a custom chevron, hidden native arrow and dark option list. Time/date/checkbox/radio
  controls follow the same dark theme. Invalid/disabled states remain legible.
- **Pills and stamps:** translucent state-coloured fills with matching borders; confirmed,
  pending/review, missed and unanswered are distinct in words and colour.
- **Dose controls:** four equal glass buttons for first answer; once answered, an edit icon opens
  a native confirmation dialog. Saving waits for the server before returning to checked state,
  preventing an optimistic edit from bypassing confirmation.
- **Data sheets:** Records is one continuous dark paper-like sheet with underlined tabs, readable
  table rhythm, monospace/tabular numbers and phone-labelled stacked rows.

## Flow decisions

1. **Thyroid is home.** `/today` returns to `/thyroid`; session landing, setup completion, back
   links and server-action redirects all use `/thyroid`.
2. **Today’s task is obvious.** Take/answer today’s dose, check in, see confirmed latest TSH;
   care shortcuts stay secondary. On desktop, pending labs appear once in the TSH row instead of
   repeating a second alert under the CTA.
3. **Clinical accuracy first.** An extracted, unconfirmed lab never shows its numeric value as
   “Latest TSH”; it appears as “TSH report · Needs review — not confirmed · Review →” and links
   straight to the report. Once confirmed, `Latest TSH` shows the value, unit, date and confirmed
   status.
4. **Care stays manageable.** Active grants are primary; expired/revoked history collapses under
   “Past access”. End access is offered only on active grants.
5. **Forms are part of the design.** No raw browser-default fields; controls, disclosures and
   action buttons share one visual language across patient, clinician and admin pages.

## Do / don't

- **Do** keep the deep petrol canvas, luminous thyroid stage and apricot accent.
- **Do** use gradients for depth in the canvas and subtle card sheen, not decorative noise.
- **Don't** replace the product with a white dashboard or add a second home screen.
- **Don't** reintroduce duplicate alert cards for the same item on desktop.
- **Don't** use light-theme text colors on dark surfaces or remove input labels for looks.
