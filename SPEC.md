# Pulse — Emergency Response Platform Specification

## 1. Project Identity & Design System

- **App Name:** Pulse
- **Stack:** Next.js (App Router, TypeScript, Tailwind CSS) + Supabase (PostgreSQL, Auth, Realtime) + MapLibre GL JS / PMTiles / OSRM
- **UI System:**
  - Ultra-minimalist, high-contrast monochrome clinical layout: matte black (`#0B0B0C`), off-white (`#FAFAFA`), warm neutral grays, `1px` hairline borders.
  - Typography: `Inter` for UI copy and `IBM Plex Mono` for incident codes, coordinates, timestamps, and vitals.
  - Color discipline: Color strictly reserved for severity badges (`CRITICAL`, `MODERATE`, `STABLE`), severe allergy alerts, reroute warnings, and primary emergency / `Accept` / `Reject` actions.
  - Zero gradients, zero heavy shadows, zero visual clutter.

---

## 2. Incident State Machine

```text
PRE_ALERT ──(cancel)──▶ CANCELLED
    │
(confirm)
    ▼
DISPATCHED ──(assign)──▶ ASSIGNED ──(identify / manual-patient)──▶ IDENTIFIED
                                                                        │
                                                                    (triage)
                                                                        ▼
    ┌──────────────────────────────────────────────────────────────▶ ROUTING
    │                                                                   │
(reject/timeout, next candidate)                              (0 candidates match)
    ▼                                                                   ▼
REROUTED ──(reject/timeout, exhausted)──────────────────────────▶ FALLBACK_TRAUMA
    │                                                                   │
(accept)                                                            (accept / close)
    ▼                                                                   ▼
  LOCKED ──────────────────────────────────────────────────────────▶ CLOSED
```

Allowed `incidents.status` values:
`PRE_ALERT`, `CANCELLED`, `DISPATCHED`, `ASSIGNED`, `IDENTIFIED`, `ROUTING`, `REROUTED`, `LOCKED`, `FALLBACK_TRAUMA`, `CLOSED`.

---

## 3. Database Schema (`supabase/schema.sql`)

| Table | Purpose | RLS / Access |
| :--- | :--- | :--- |
| `profiles` | Patient identity, blood group, allergies, contraindicated meds, NFC UID | Server-only (`SUPABASE_SECRET_KEY`); no `anon` policy |
| `hospitals` | NH45 corridor hospitals, capabilities, live availability toggles | `anon` read-only SELECT + Realtime enabled |
| `ambulances` | 108 ambulance units, driver, coordinates, availability status | `anon` read-only SELECT |
| `incidents` | Core incident state, vitals, candidate queue, active hospital | `anon` read-only SELECT + Realtime enabled |
| `profile_access_logs` | Audit trail for every `nfc` / `code` / `dispatch_push` profile read | Server-only (`SUPABASE_SECRET_KEY`); no `anon` policy |

> **Security Note:** `anon` SELECT policies on `incidents`, `hospitals`, and `ambulances` are demo-friendly so browser Realtime subscriptions work without auth setup. Production deployments must lock all tables behind authenticated roles.

---

## 4. Triage & Hospital Matching Engine (`lib/triage.ts`)

Transparent, rule-based decision-support (not AI diagnosis):
- **Shock Index:** `hr / sbp` (guarded when `sbp <= 0`).
- **CRITICAL:** `sbp <= 0` OR `shock_index > 0.9` OR `gcs <= 12` OR `spo2 < 92` OR `heavy_bleeding === true`
  - Required capabilities: `['icu', 'oxygen', 'blood_bank', 'trauma_surgeon']` (+ `'neurosurgery'` if `head_injury === true`).
- **MODERATE:** `shock_index > 0.7` OR `gcs === 13`
  - Required capabilities: `['basic_er', 'oxygen', 'ct_scan']`.
- **STABLE:** otherwise
  - Required capabilities: `['basic_er']`.
- **Matching & Ranking:** Filters hospitals matching all `required_capabilities` and active availability toggles (`accepting_trauma`, plus `icu_available`, `oxygen_available`, `blood_bank_available` as required), ranks by Haversine distance (with optional OSRM ETA helper that falls back to Haversine on timeout), and returns top 4 candidates. If 0 match, falls back immediately to the nearest `is_govt_trauma = true` hospital (`FALLBACK_TRAUMA`).

---

## 5. API Contracts (`app/api/...`)

| Method & Path | Request Body | Behavior / Response |
| :--- | :--- | :--- |
| `POST /api/incidents/impact` | `{ crash_lat, crash_lng, profile_id? }` | Creates `PRE_ALERT` incident. Returns `201 { incident }`. |
| `POST /api/incidents/[id]/cancel` | `{}` | Transitions incident to `CANCELLED`. Returns `{ incident }`. |
| `POST /api/incidents/[id]/confirm` | `{}` | Generates 6-digit `incident_code` (`code_expires_at = NOW() + 2h`), sets `DISPATCHED`. Returns `{ incident }`. |
| `POST /api/incidents/[id]/assign` | `{ ambulance_id }` | Assigns ambulance, marks it `busy`, sets `ASSIGNED`. Returns `{ incident, ambulance }`. |
| `POST /api/incidents/[id]/identify` | `{ nfc_uid? \| incident_code?, paramedic_id }` | Validates `status != 'CLOSED'` and `code_expires_at > NOW()`, logs to `profile_access_logs`, sets `intake_mode` and `IDENTIFIED`. Returns `{ incident, profile }`. |
| `POST /api/incidents/[id]/manual-patient` | `{ manual_patient }` (or flat fields) | Saves `manual_patient` JSONB, sets `intake_mode = 'manual'`, `IDENTIFIED`. Returns `{ incident }`. |
| `POST /api/incidents/[id]/triage` | `{ vitals }` (or flat `hr, sbp, spo2, gcs, ...`) | Evaluates triage, ranks up to 4 hospitals, sets `ROUTING` (or `FALLBACK_TRAUMA` if 0 match). Returns `{ incident, triage, candidates, active_hospital }`. |
| `POST /api/incidents/[id]/hospital-response` | `{ hospital_id, action: 'accept'\|'reject'\|'timeout', reason? }` | Verifies `hospital_id === active_hospital_id`. `accept` -> `LOCKED`. `reject`/`timeout` -> next candidate (`REROUTED`) or nearest govt trauma (`FALLBACK_TRAUMA`). Returns `{ incident }`. |
| `PATCH /api/hospitals/[id]` | `{ accepting_trauma?, icu_available?, oxygen_available?, blood_bank_available? }` | Updates live hospital availability toggles. Returns `{ hospital }`. |
| `GET /api/demo/bootstrap` | — | Returns `{ hospitals, ambulances, active_incidents, demo_profiles }`. |
