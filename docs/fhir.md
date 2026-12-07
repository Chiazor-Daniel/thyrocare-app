# FHIR R4 export API

ThyroCare exposes a deliberately small, **read-only** FHIR R4 subset so a
patient can hand their record to another system and a clinician can pull it
without scraping HTML. It is implemented in `lib/fhir/` and mounted under
`app/api/fhir/`. There is no write access, no search beyond the patient
parameter, no SMART/OAuth and no HL7 validator certification.

## Endpoints

| Endpoint | Returns | Required scope |
|---|---|---|
| `GET /api/fhir/$metadata` | `CapabilityStatement` (public, cacheable 5 min) | none |
| `GET /api/fhir/Patient/{id}` | One `Patient` | self or `summary` |
| `GET /api/fhir/Observation?patient={id}` | Lab results and wearable vital signs as `Observation`s | self or `labs` |
| `GET /api/fhir/DiagnosticReport?patient={id}` | One report per sample, with `result` references | self or `labs` |
| `GET /api/fhir/MedicationRequest?patient={id}` | Current medication order | self or `summary` |
| `GET /api/fhir/MedicationAdministration?patient={id}` | Dose events | self or `summary` |
| `GET /api/fhir/Bundle?patient={id}` | Everything for that patient in one `collection` bundle | self or `labs` |

`patient` accepts `1` or `Patient/1`. Patients may only read their own id;
clinicians need an active, unexpired, unrevoked grant carrying the scope in
the table. Every successful read writes an `audit_events` row with action
`fhir.read` and the scope that allowed it (`self` or the grant scope).

Responses are `application/fhir+json`, `Cache-Control: no-store`, with
`x-request-id` from the proxy. Errors are `OperationOutcome` bodies with the
matching HTTP status (400 invalid, 401 not signed in, 403 forbidden).

## Mapping

| Data | FHIR | Notes |
|---|---|---|
| Display name, id | `Patient` | No address, contact or identifier beyond the app id |
| TSH, FT4, T3 | `Observation` | LOINC `3016-3`, `3024-7`, `3051-0`; UCUM units `mIU/L`, `pmol/L`, `nmol/L` |
| Wearable heart rate | `Observation` | LOINC `8867-4`, category `vital-signs`, UCUM `/min`, `device.display` from the ingest `source`; id `sensor-{n}` so it cannot collide with lab result ids |
| Report version, lab, sample date | `DiagnosticReport` | `final` when the patient confirmed the report, `preliminary` otherwise; each result's `Observation` is `final` when that value was confirmed |
| Medication name, dose | `MedicationRequest` | `intent: order`, authored by the patient-entered record; carries a note that it is unverified |
| Dose log | `MedicationAdministration` | taken / delayed → `completed` (delayed carries `statusReason`), skipped / missed → `not-done` with a reason, anything else `unknown` |

Only `lab_results.is_current = 1` rows are exported. A correction creates a new
version and a new current row; old versions stay in SQLite but are not part of
the export surface.

Heart-rate readings arrive through `POST /api/sensor/readings` (gateway bearer
key), not through FHIR. The newest 100 readings per patient appear in the
`Observation` search and in the collection `Bundle`; older rows stay in SQLite.

## What this is not

- Not certified by the HL7 FHIR validator; validation is structural (zod plus
  reference-integrity checks) against the subset this app produces.
- Not a full server: no `_search` parameters other than `patient`, no
  `_include`, no paging, no `$everything` operation, no write or transaction
  interactions, no subscriptions.
- Not SMART on FHIR: authentication is the same session cookie as the web app.
- Not a legal medical record: values are patient-entered unless a lab file was
  uploaded and confirmed by the patient. Clinician notes are never exported.

## Example

```sh
# with a browser session cookie
curl -s -b 'tc_session=…' 'http://localhost:3000/api/fhir/Bundle?patient=1' | jq '.entry | length'
curl -s 'http://localhost:3000/api/fhir/$metadata' | jq '.fhirVersion'
```

Tests: `tests/unit/fhir.test.ts` covers mapping, scopes, reference integrity
and the capability statement. The browser download link lives on
`/records` and `/prepare`.
