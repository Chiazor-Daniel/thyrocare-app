# The clinician–patient connection

This is the part that turns "a record" into a care relationship: a verified
identity on the other side, a way to invite each other, a delivery channel for
notices, a visible acknowledgment that the record was opened, a lifecycle with
expiry and renewal, and a visit that the printable summary belongs to.

It is still a **student prototype with synthetic data**, not a clinical
communication system. The limits are listed at the end.

## The loop

```mermaid
sequenceDiagram
  participant P as Patient
  participant A as ThyroCare
  participant C as Clinician
  P->>A: Create a one-time code (scope + days)
  P-->>C: Give the code out of band
  C->>A: Claim the code
  A->>A: Verify the clinician, write the grant, consume the code
  A-->>P: Notice: access granted
  A-->>C: Notice: new shared record
  C->>A: Open the record
  A-->>P: Notice + patient-visible "last opened" entry
  C->>A: Write a message for the patient
  A-->>P: Notice (no message text); patient reads it in Messages
  P->>A: Open Messages and mark the conversation read
  A-->>C: Read receipt
  C->>A: Add a post-visit note after the visit
  A-->>P: Notice; the note appears in Prepare
  P->>A: Renew or end access
  A-->>C: Notice with the new expiry, or that access ended
```

Either side can start it:

| Direction | Who creates the code | Who claims it | What it carries |
|---|---|---|---|
| Clinician invites patient | clinician | patient | summary (+ labs / files), 1–90 days. **Never** medication changes |
| Patient invites clinician | patient | clinician | summary + any of labs / files / amend, 1–90 days |
| Direct grant | patient | — | the same scope choice, from the verified-clinician list |

The plaintext code is shown exactly once, in the response that creates it. Only
a SHA-256 hash is stored (`share_invites.code_hash`), so a lost code is replaced,
never recovered. Codes expire after 48 hours and are single use.

## Identity rule

A grant is only useful to a clinician who is:

- role `clinician`,
- `account_status = 'active'`,
- `verification_status = 'verified'`,
- attached to a clinic (`clinic_id` not null).

`lib/access.ts` enforces this in `activeGrant` (so an unverified clinician cannot
read even with a grant row) and in `grantableClinicians` (so patients never see an
unverified account in the dropdown). A clinic administrator records the
registration number on the clinic page; the demo boot verifies the demo clinician
only.

`amend` is opt-in and patient-only. A clinician-created code drops it even if the
form was tampered with. This is the existing P0 rule: a read grant must never
quietly become a treatment-record write.

## Tables

| Table | Purpose |
|---|---|
| `share_invites` | hashed one-time codes, creator role, proposed scope and days, 48 h expiry |
| `notifications` | durable per-user inbox + delivery state (`pending` / `sent` / `skipped` / `failed`) |
| `grant_views` | one row per grant per local day; the patient-visible "who has looked" ledger |
| `patient_messages` | clinician→patient notes the patient can read; `read_at` feeds the receipt |
| `appointments` | scheduled visit, patient note, post-visit note, status |
| `share_grants` | the existing grant, now with `end_reason` and `renewed_at` |
| `clinician_profiles` | now with `verification_status`, `license_id`, `verified_at` |

Writes that create a grant and consume a code run inside `tx()` (`lib/db.ts`):
`BEGIN IMMEDIATE`, commit, rollback on failure.

## Notifications

`lib/notify.ts` always writes the in-app row first. Delivery is a separate,
idempotent step:

- `RESEND_API_KEY` + `NOTIFY_FROM` set → an email through the Resend HTTP API,
  retried once, then `sent` or `failed`.
- otherwise `NOTIFY_WEBHOOK_URL` set → one JSON POST per notification.
- otherwise → `skipped`, with the reason "in-app only".

The body never carries a clinical value: it says a record was shared, that access
expires, or that a message exists. The link is where the detail lives.

Delivery is flushed immediately by the action that caused it, and by the
scheduler. When a page loads it kicks a bounded flush without blocking the
render; a slow provider never holds up a record.

## Lifecycle

- **Scheduler**: `lib/scheduler.ts` runs an opt-in interval
  (`SCHEDULER_ENABLED=1`) and the same work is exposed at
  `GET/POST /api/cron/tick` behind `CRON_SECRET`. A tick raises expiry notices,
  24-hour visit reminders and flushes pending delivery. Every notice is
  deduplicated, so ticks are safe to repeat.
- **Expiry warning** at 3 days and 1 day, once per threshold. If the scheduler is
  off, the next page load raises the same notices (`ensureGrantNotices`).
- **Renew** from the patient's Shared access page (`/care/access`, `+7/+30/+90`); the clinician is
  notified with the new expiry.
- **Request renewal** from the clinician's patient-record header when 7 days or fewer remain.
- **End access** is a named, confirmed action. It revokes immediately, notifies the
  clinician, and leaves the patient a durable receipt with the delivery state.
- Replaced grants are marked `end_reason = 'replaced'`; revoked ones `'revoked'`.

## Two-way messages

Each patient/clinician pair has one thread. The clinician writes from the patient
record's Messages tab (`/clinician/patients/[id]?tab=messages`); the patient
replies from `/care/messages`. Both sides get a notice that a message exists
(never the text), and message alerts are delivered out of band but kept out of
the in-app Updates ledger so unread counts do not double. Both sides mark the
selected conversation read, which sends a read receipt. The thread is scoped to
the active grant.

## Care-team roles

A patient can grant several clinicians at once. Each grant carries a role
(`primary`, `specialist`, `other`, or the default `clinician`) that the patient
sets from the care-team list. One live grant per pair is deliberate: a new grant
for the same clinician replaces the old one instead of stacking duplicate access.

## Visits

The patient schedules a visit from `/prepare/visits/new` (patient timezone) and
optionally names a clinician who currently has a grant. The printable summary
takes `?appt=<id>` and prints the visit date, time and clinician. The clinician
records a post-visit note from the record Visits tab; the patient sees it in
`/prepare/visits` and gets a notification.

## What is still out of scope

- **No external registry is assumed.** The adapter is real, but a deployment must
  supply a registry URL and credentials; otherwise the clinic attestation is the
  trust anchor.
- **One thread per pair, not a general chat inbox.** No attachments, no group
  threads, no read-until semantics beyond a timestamp.
- **One live grant per pair.** Deliberate dedupe, not a stack of grants.
- **Cross-host scale.** Rate limits and live events are durable in SQLite and work
  across processes on one database. Hosts that do not share a database still need
  Redis (or another shared store).
- **No calendar sync.** Visits live in ThyroCare; they are not pushed to an
  external calendar.
- **Metrics and the in-process listener remain per-process.** The SSE route tails
  `live_events`, so pages still converge across processes.

## Tests

`tests/unit/care.test.ts` covers both invitation directions, wrong-role and
reused/expired codes, the unverified-clinician refusal, direct-grant replacement,
care-team roles, the daily view ledger, two-way messages and read receipts,
visits, and expiry notices. `tests/unit/notify.test.ts` covers dedupe, the skipped
state, a real webhook POST, and the Resend HTTP payload. `tests/unit/scheduler.test.ts`
covers idempotent visit reminders. `tests/unit/verification.test.ts` covers the
clinic fallback and a registry refusal.
