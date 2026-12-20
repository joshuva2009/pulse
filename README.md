# Pulse — Automated Emergency Triage & Zero-Delay Hospital Routing

## 1. Overview & Problem Statement

In roadway emergencies along high-speed corridors such as Chennai–Chengalpattu (NH45), critical golden-hour minutes are lost across disconnected handoffs: riders cannot communicate clinical allergies if incapacitated, 108 dispatchers lack patient medical context, and ambulances stall waiting for manual hospital pre-approval or arrive at facilities lacking ICU beds, blood stock, or neurosurgery.

**Pulse** is a real-time clinical coordination platform connecting riders, 108 central dispatch, responding paramedics, and hospital emergency desks. Routing begins immediately toward the nearest **capability-matched, currently available** facility, with automated 25-second exception rerouting and Government Trauma Center fallback if a receiving ER cannot accept intake.

---

## 2. System Architecture & State Machine

Pulse operates as a server-validated state machine persisted in PostgreSQL and synchronized live across all role consoles via Supabase Realtime:

```text
PRE_ALERT ──(cancel)──▶ CANCELLED
    │
(confirm: 6-digit code, 2h TTL)
    ▼
DISPATCHED ──(assign 108 unit)──▶ ASSIGNED ──(NFC / code / manual)──▶ IDENTIFIED
                                                                           │
                                                                 (triage & road rank)
                                                                           ▼
    ┌────────────────────────────────────────────────────────────────▶ ROUTING
    │                                                                      │
(reject / 25s timeout, next candidate)                       (0 private ERs match)
    ▼                                                                      ▼
REROUTED ──(candidates exhausted)─────────────────────────────────▶ FALLBACK_TRAUMA
    │                                                                      │
(accept)                                                               (accept)
    ▼                                                                      ▼
  LOCKED ◀─────────────────────────────────────────────────────────────────┘
```

1. **Zero-Wait Routing:** Paramedic triage locks onto Candidate #1 immediately (`ROUTING`) rather than idling on hospital pre-approval.
2. **Audit-Logged Intake:** Every patient lookup via NFC UID or 6-digit code writes an entry to `profile_access_logs` (`nfc`, `code`, or `dispatch_push`).
3. **Resilient Fallback:** If all up to 4 candidate facilities reject or fail to respond within 25 seconds, Pulse automatically routes to the nearest `is_govt_trauma = true` trauma center (`FALLBACK_TRAUMA`).

---

## 3. Clinical Consoles & Workflow

| Route | Role | Key Responsibilities |
| :--- | :--- | :--- |
| `/` | Hub | Role status telemetry, workflow summary, Login ID access, and demo state reset (`/api/demo/reset`) |
| `/rider` | `rider` | MapLibre crash location picker + Nominatim street address lookup, foreground `DeviceMotionEvent` spike detection, silent early `PRE_ALERT` ping, 15s countdown cancellation, 6-digit dispatch code, and collapsible Medical ID / NFC manager |
| `/dispatch` | `dispatcher` | Simulated 108 CAD console with regional unit/incident overview map, live mission elapsed timer, and ambulance unit assignment (`/api/incidents/[id]/assign`) |
| `/paramedic` | `paramedic` | Web NFC (`NDEFReader`) / 6-digit code / manual fallback identification, high-contrast allergy & contraindicated medication alerts, real-time symptom + vitals triage engine, standalone Mode B intake, and dual-leg road map (`Driver → Crash → Hospital`) with Google Maps turn-by-turn deep links |
| `/hospital` | `hospital` | Live facility availability toggles (`accepting_trauma`, `icu_available`, `oxygen_available`, `blood_bank_available`), 2-second scannable patient & allergy banner, field symptoms strip, 25s auto-reroute countdown, and one-tap Accept / Reject actions |
| `/login`, `/signup` | Auth | Case-insensitive **Login ID or Email** sign-in (`/api/auth/login-id`), searchable Quick Sign-In Directory (`/api/auth/directory`), and 4-role account provisioning (`/api/auth/register`) |

---

## 4. Rule-Based Triage & Symptom Engine

To keep emergency decision support auditable, deterministic, and functional at `0ms` without external inference calls, `lib/triage.ts` (`evaluateTriage`) combines vital sign thresholds with `lib/symptom-detector.ts` (`analyzeSymptoms`) using safety-first escalation (`CRITICAL > MODERATE > STABLE`):

- **Shock Index (`HR / SBP`):** Computed live (`sbp <= 0` guarded cleanly).
- **Vitals Acuity Rules:**
  - `CRITICAL`: `sbp <= 0`, `shock_index > 0.9`, `gcs <= 12`, `spo2 < 92`, or `heavy_bleeding === true` → requires `['icu', 'oxygen', 'blood_bank', 'trauma_surgeon']` (`+ 'neurosurgery'` when `head_injury === true`).
  - `MODERATE`: `shock_index > 0.7` or `gcs === 13` → requires `['basic_er', 'oxygen', 'ct_scan']`.
  - `STABLE`: otherwise → requires `['basic_er']`.
- **Negation-Aware Symptom Cues:** Evaluates quick clinical chips (`QUICK_SYMPTOM_OPTIONS`) alongside paramedic scene notes/voice transcripts while ignoring negated phrases (e.g., `"no head injury"`, `"not bleeding"`).
- **Road-Ranked Matching:** Filters hospitals matching every required capability and active resource toggle, then ranks top 4 candidates by real road driving duration.

---

## 5. Offline-Resilient Maps & GODL Hospital Directory

- **Local Zero-Latency Vector Basemap:** `lib/map-style.ts` registers a `pmtiles://` protocol handler serving `public/maps/corridor.pmtiles` (~8.0 MB Chennai–Chengalpattu corridor extract) directly via MapLibre GL JS with automatic fallback to monochrome CARTO raster tiles if unavailable.
- **Dual-Mirror Real Road Routing:** `lib/routing.ts` (`/api/route`) queries OSRM (`router.project-osrm.org`) with automatic fallback to FOSSGIS (`routing.openstreetmap.de`), returning GeoJSON polylines and turn-by-turn street instructions (and clean straight-line road-factor fallback only if fully offline).
- **Real Street Addresses:** `lib/geocode.ts` (`/api/geocode`) wraps OpenStreetMap Nominatim with in-memory caching and 3.5s timeouts for interactive map pinning and place search.
- **GODL-India Directory Compatibility:** Seeded 15 real NH45/Chennai hospitals in `data/hospitals.godl.json` structured around National Health Portal / Open Government Data Platform India (`GODL-India / NDSAP`) fields, accompanied by `scripts/import-godl.mjs` for normalizing external CSV or GeoJSON hospital datasets into JSON and Supabase upsert SQL.

---

## 6. Security, RBAC & Privacy Architecture

- **Cookie-Backed Authentication:** Uses Supabase Auth via `@supabase/ssr` (`lib/supabase/server.ts`, `lib/supabase/client.ts`) and `proxy.ts` for session refresh.
- **Server-Managed RBAC:** Roles (`rider`, `paramedic`, `dispatcher`, `hospital`) and facility/unit bindings reside strictly in `public.user_accounts` (`lib/auth.ts`), never in client-editable user metadata.
- **Cross-Entity Authorization:**
  - Riders can only create, view, confirm, or cancel their own incidents.
  - Paramedics exclusively perform patient identification, manual intake, standalone creation, and triage.
  - Dispatchers exclusively assign available 108 units.
  - Hospitals can only toggle availability or accept/reject alerts targeted at their own `hospital_id`.
- **Medical Data Isolation & RLS:** `profiles` and `profile_access_logs` have no `anon` access and are queried exclusively through server-only `supabaseAdmin` routes (`lib/supabase/admin.ts`). Map popups sanitize dynamic strings via safe DOM `textContent` construction (`lib/map-dom.ts`), `tel:` links are stripped to dialable characters, and `next.config.ts` applies baseline security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`).

---

## 7. Tech Stack & Project Structure

- **Framework:** Next.js 16 (App Router, Cache Components, TypeScript, Tailwind CSS v4)
- **Database & Realtime:** Supabase PostgreSQL, Auth, Row Level Security, Realtime
- **Mapping:** MapLibre GL JS, PMTiles, OSRM, OpenStreetMap Nominatim

```text
app/
  api/              Server-only Route Handlers (auth, incidents, hospitals, geocode, route, demo)
  dispatch/         108 Dispatch Center console
  hospital/         Hospital ER dashboard
  login/, signup/   Login ID & email authentication + role provisioning
  paramedic/        Paramedic intake, triage, and dual-leg routing console
  rider/            Rider crash detection & pre-alert app
components/         AuthGuard, ClinicalHeader, IncidentStepper, DispatchMap, RouteMap, RiderLocationPicker
data/               GODL-India corridor hospital JSON dataset
lib/                Auth guards, triage & symptom engines, OSRM/Nominatim/PMTiles utilities, Supabase clients
public/             Local PMTiles basemap archive, MapLibre worker, demo Login ID directory
scripts/            GODL CSV/GeoJSON importer, idempotent Auth Login ID seeder, RBAC E2E test suite
supabase/           Schema, seed data, GODL & real-address migrations, tightened RLS & Auth migration
```

---

## 8. Setup, Seeding & Verification

### Local Setup

1. **Environment Variables:** Copy the template and populate your Supabase URL, publishable key, and secret key:
   ```bash
   cp .env.local.example .env.local
   ```
2. **Database Schema & Migrations:** Run the SQL files in `supabase/` inside your Supabase SQL Editor in order:
   1. `supabase/schema.sql`
   2. `supabase/seed.sql`
   3. `supabase/migrate_godl_hospitals.sql`
   4. `supabase/migrate_real_locations.sql`
   5. `supabase/migrate_auth.sql`
3. **Provision Auth Accounts & Login IDs:**
   ```bash
   node scripts/seed-auth-users.mjs
   ```
   Provisions real Supabase Auth accounts and `badge_id` Login IDs (`RDR-CRIT-02`, `DISP-NH45-01`, `EMT-TN-402`, `ER-NIN-001`..`ER-NIN-015`) with default demo password `PulseDemo#2026`.
4. **Install & Run:**
   ```bash
   npm install
   npm run dev
   ```
5. **Verify Typecheck, Production Build & RBAC E2E Flow:**
   ```bash
   npx tsc --noEmit
   npm run build
   node scripts/test-flow.mjs
   ```

### Vercel Deployment

1. Import the GitHub repository into **Vercel** with the default Next.js preset.
2. Add `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY` under Vercel **Environment Variables**.
3. Deploy — `next.config.ts` serves `public/maps/corridor.pmtiles` with immutable edge caching, and HTTPS enables live GPS, `DeviceMotionEvent`, and Android Chrome Web NFC on mobile devices.
