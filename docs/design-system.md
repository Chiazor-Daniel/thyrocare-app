# ThyroCare design system

Updated: 2026-12-17. Direction: **Nord-inspired clinical structure with ThyroCare's own identity**.
Nord Design System (Nordhealth) was the reference selected from `awesome-design-systems`: light,
calm surfaces, clear type hierarchy, restrained borders and task-led composition. ThyroCare keeps
its **apricot `#ffad71`** action accent, the dual-lobe brand mark and the luminous blue/apricot
thyroid visual.

## Tokens (`app/globals.css`)

| Token | Value | Use |
|---|---|---|
| `--bg` | `#f4f7f8` | App canvas and pale chrome |
| `--surface` | `#ffffff` | Cards, forms, sheets, rail |
| `--surface-2` | `#eef3f5` | Inset controls and neutral pills |
| `--text` | `#0b2a36` | Primary ink |
| `--text-2` | `#28434e` | Secondary ink |
| `--muted` | `#586e77` | Supporting copy, labels, metadata |
| `--apricot` | `#ffad71` | Primary fills, active markers, chart accent |
| `--apricot-ink` | `#3a1d0b` | Text on apricot fills |
| `--accent-text` | `#934007` | Links and text accents on light surfaces |
| `--accent-soft` | `#fff1e6` | Selected/active tints and avatars |
| `--accent-line` | `#ffd2b3` | Warm dividers and attention borders |
| `--line` / `--line-strong` | `#d8e3e7` / `#bfcfd5` | Dividers and control borders |
| `--taken` / `-bg` / `-line` | `#116b50` / `#e8f6ef` / `#bfe4d3` | Confirmed, active, successful |
| `--delayed` / `-bg` / `-line` | `#8a4a0e` / `#fff4e5` / `#eed2aa` | Attention, review needed |
| `--missed` / `-bg` / `-line` | `#a32727` / `#fdeeee` / `#f1c5c5` | Danger, missed, emergency |
| `--focus` | `#a94f15` | 3 px keyboard focus outline |

`--petrol` (`#062733`) remains the deep brand colour. It is used on the focused `/thyroid`
anatomy stage, the illuminated illustration card on Today, and the device frames on the public page.
The `/thyroid` route scopes the dark stage tokens locally; the rest of the product stays light.

## Typography and spacing

- Typeface: **Plus Jakarta Sans** (`next/font/google`).
- Display headings: 700 weight, tight tracking (`-0.04em`), 32–44 px responsive.
- Body: 16 px / 1.45; supporting copy 15 px / 1.5; metadata 12–14 px.
- Cards: 14 px radius, 1 px `--line` border, 22–24 px padding, near-flat `--shadow`.
- Touch targets: controls and icon-only actions remain at least 44 px high.
- Reading pages use a 680 px measure. Today uses a 1160 px max grid that collapses cleanly
  before the 232 px desktop rail competes with its right column.

## Composition rules

1. **One primary action per view.** Apricot fills only the main action (`Start check-in`, `Send
   message`, `Save …`). Secondary actions are white bordered buttons or text links.
2. **Task first, then record.** Today answers: how am I, did I take my medicine, what needs my
   attention? Details live in Thyroid, Journal, Records, Prepare and Care team.
3. **No nested dashboard stack.** Summary cards repeat no data already visible beside them. Care
   and messages appear where the patient acts on them.
4. **Clinical state is explicit.** Pending, unconfirmed, missed, no response and confirmed have
   different words and colours. A missing answer is never rendered as a miss.
5. **Permission scope is visible near the control.** A read-only grant says why medication changes
   are unavailable; the amend form exists only when `amend` is in the active grant.
6. **Quiet secondary surfaces.** `Records` reads like one sheet with tabs, not a grid of cards.
   Past care-team grants are collapsed under “Past access”; the active relationship stays primary.
7. **Identity stays local and recognisable.** The thyroid illustration is a destination and a focal
   object, not background wallpaper repeated on every page.

## Components

- **Navigation:** four phone tabs (`Today`, `Journal`, `Records`, `Account`) with Care team and
  Prepare visit inside Today; desktop turns the same nav into a white rail with Care links and a
  signed-in user footer. `/thyroid` keeps the Today tab active.
- **Cards:** white by default; `.attention-card` / `.checkin-card` use warm apricot tints, not
  gradients or glass.
- **Pills:** light tinted backgrounds with dark readable state text.
- **Inputs:** white fill, `--line-strong` border, visible label, warm focus ring. Two time inputs
  stack below their minimum comfortable width.
- **Dialogs:** native `<dialog>` for dose edits and destructive confirmations; light surface,
  scrim, clear cancel/confirm order.
- **Toasts:** pale green success / pale red error, always paired with a readable status role.
- **Print:** white paper, black text, hidden navigation and action buttons; verified through print
  media emulation on the visit summary.

## Do / don't

- **Do** keep the apricot as a deliberate accent and primary action colour.
- **Do** preserve the deep petrol + luminous thyroid illustration as the identity moment.
- **Do** leave whitespace and let task ordering carry the hierarchy.
- **Don't** reintroduce stacked duplicate dashboards, glass panels, decorative gradients or a
  second accent hue.
- **Don't** use light apricot as text on white; use `--accent-text` for readable links.
- **Don't** rely on colour alone for dose, lab review or permission state.

## Responsive and accessible baseline

- Verified at 320, 390, 768, 900, 1024 and 1280 px across patient, clinician, admin, auth and
  public routes (252 route/viewport combinations, zero overflow/accessibility structural findings).
- Phone lab tables become labelled blocks; the clinician check-in filter grid becomes one column
  at 320 px; the Today grid reflows when the desktop rail leaves less than ~700 px.
- Keyboard focus is a 3 px `--focus` outline; reduced-motion disables animation/transition; print
  hides app chrome.
