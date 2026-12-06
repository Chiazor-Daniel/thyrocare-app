# Architecture

One Next.js 16 process, one SQLite file, one uploads directory. No queue, no
external database, no second instance — the single-process design is what makes
the real-time bus and the rate limits simple, and it is the main scaling limit
(see `threat-model.md` and `README.md`).

## Context

```mermaid
flowchart LR
  P[Patient browser] -->|HTTPS, session cookie| A
  C[Clinician browser] -->|HTTPS, session cookie + TOTP| A
  A[ThyroCare<br/>Next.js 16 App Router] --> D[(SQLite<br/>thyrocare.db WAL)]
  A --> U[(uploads/<br/>AES-256-GCM lab files)]
  A -->|best-effort JSON POST| W[Alert webhook]
  S[Prometheus / operator] -->|GET /api/metrics, /api/health| A
```

## Request path

```mermaid
flowchart TD
  R[Request] --> X[proxy.ts<br/>request id, access log,<br/>security headers]
  X -->|/api/fhir/*, /api/health,<br/>/api/metrics, /api/events,<br/>/api/lab-files/*| H[Route handler]
  X -->|page or server action| N[App Router + actions.ts]
  N --> S[session: HMAC cookie]
  S --> Z[zod validation]
  Z --> Q[lib/queries.ts, lib/services/*<br/>parameterised SQL]
  H --> S2[userFromRequest / grant scope]
  S2 --> Q
  Q --> DB[(SQLite)]
  Q --> AU[audit_events row]
  Q --> EV[globalThis event bus]
  EV --> SSE[/api/events SSE/]
  Q --> M[metrics registry<br/>globalThis]
  M --> PM[/api/metrics/]
```

`proxy.ts` never authenticates and never imports `lib/db`. Identity, grant
scope and validation are re-checked in every page, action and route handler.

## Data model

```mermaid
erDiagram
  users ||--o| patient_profiles : "patient"
  users ||--o| clinician_profiles : "clinician"
  clinics ||--o{ clinician_profiles : staffs
  users ||--o{ medications : owns
  users ||--o{ symptom_entries : records
  users ||--o{ lab_reports : uploads
  users ||--o{ clinician_notes : writes
  users ||--o{ share_grants : "grants (patient)"
  users ||--o{ share_grants : "receives (clinician)"
  medications ||--o{ medication_schedules : versioned_by
  medication_schedules ||--o{ dose_events : schedules
  symptom_entries ||--o{ symptom_items : contains
  lab_reports ||--o{ lab_files : has
  lab_reports ||--o{ lab_results : has
  users ||--o{ audit_events : acts_in

  users {
    int id PK
    text email
    text role "patient | clinician | clinic_admin | system_admin"
    text password_hash
    text mfa_secret
    int session_version
  }
  patient_profiles {
    int user_id FK
    text condition
    text timezone
  }
  clinics {
    int id PK
    text name
    text timezone
  }
  clinician_profiles {
    int user_id FK
    text title
    int clinic_id FK
    text account_status "active | invited | suspended"
  }
  medications {
    int id PK
    int patient_id FK
    text name
    real dose_value
    text dose_unit
    text source
    text verification_status
  }
  medication_schedules {
    int id PK
    int medication_id FK
    text times_json
    date start_date
    date end_date
    int version
  }
  dose_events {
    int id PK
    int patient_id FK
    int schedule_id FK
    text scheduled_at
    text response_status
    text responded_at
    text reason
  }
  symptom_entries {
    int id PK
    int patient_id FK
    text captured_at
    text local_date
    text red_flag_level
    text context_text
  }
  symptom_items {
    int id PK
    int entry_id FK
    text symptom_code
    text label
    text severity
    text onset_text
    text trend
  }
  lab_reports {
    int id PK
    int patient_id FK
    date sample_date
    text laboratory_name
    text extraction_status
  }
  lab_files {
    int id PK
    int report_id FK
    text storage_path
    int encrypted
    text iv
  }
  lab_results {
    int id PK
    int report_id FK
    text test_code
    text value_text
    real value_num
    text unit
    real ref_low
    real ref_high
    int is_current
    int version
    text confirmed_at
  }
  share_grants {
    int id PK
    int patient_id FK
    int clinician_id FK
    text scope_json
    text expires_at
    text revoked_at
  }
  clinician_notes {
    int id PK
    int clinician_id FK
    int patient_id FK
    text note
    text review_state
    text created_at
  }
  audit_events {
    int id PK
    int actor_id FK
    int patient_id FK
    text action
    text resource_type
    int resource_id
    text created_at
  }
```

Notes:

- `lab_results.is_current = 1` is the only value the app and FHIR read; a
  correction inserts a new version and flips the old one.
- `share_grants` is the whole authorization model between users: an active,
  unexpired, unrevoked row with the needed scope.
- `audit_events` is append-only by convention; it is written by actions, route
  handlers and the FHIR layer.

## Real-time and fallbacks

- The event bus and metrics registry live on `globalThis` because pages,
  actions and route handlers are separate module graphs in Next.js.
- SSE is per-user scoped; frames carry event types and ids, not PHI.
- If the stream fails, `LiveUpdates` polls; if the chart fails, the table
  remains; if the DB fails, the error boundary renders and `/api/health`
  reports 503.

## Where to look in code

| Concern | File |
|---|---|
| Schema, migrations, audit, busy retry | `lib/db.ts` |
| Session, roles, request auth | `lib/session.ts` |
| Access and grant scope | `lib/access.ts` |
| Validation at boundaries | `lib/validation.ts` |
| FHIR mapping and authorization | `lib/fhir/*` |
| SSE bus and route | `lib/events.ts`, `app/api/events/route.ts` |
| Metrics registry | `lib/metrics.ts`, `lib/product-metrics.ts` |
| Resilience | `lib/resilience.ts`, `lib/rate-limit.ts`, `lib/alerts.ts` |
