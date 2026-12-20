# Pulse — Automated Emergency Triage & Zero-Delay Hospital Routing

Pulse connects riders, 108 central dispatch, responding paramedics, and receiving hospital emergency desks over real-time telemetry so ambulance routing begins immediately without waiting for manual hospital pre-approval.

## Key Capabilities

- **Rider Safety App (`/rider`):** Early cloud crash pre-alert, 15-second cancellation countdown, foreground motion spike listener, interactive MapLibre location picker with Nominatim street address resolution, 6-digit incident code fallback, and editable Medical ID / NFC profile.
- **108 Dispatch Center (`/dispatch`):** Live NH45 corridor map, real-time incoming alert queue, elapsed mission timer, and 108 ambulance unit assignment.
- **Paramedic Console (`/paramedic`):** Web NFC wristband/tag scan, 6-digit code intake or manual patient fallback, severe allergy & contraindicated medication alerts, deterministic rule-based triage & symptom cue engine (`0ms` offline-capable), and dual-leg driving route visualization (`Driver -> Crash -> Hospital`) with Google Maps deep links.
- **Hospital Dashboard (`/hospital`):** Live ER availability toggles (trauma intake, ICU, oxygen, blood bank), incoming critical alert telemetry, 25-second auto-reroute exception countdown, and one-tap Accept / Reject actions with automatic Government Trauma Center fallback.
- **Offline-Resilient Maps & Auth:** Local `public/maps/corridor.pmtiles` vector basemap rendered in MapLibre GL JS, OSRM/FOSSGIS dual-mirror road routing, GODL-India compatible hospital directory, and server-enforced RBAC backed by Supabase Auth & RLS.

## Tech Stack

- **Framework:** Next.js 16 (App Router, TypeScript, Tailwind CSS v4)
- **Backend & Realtime:** Supabase (PostgreSQL, Row Level Security, Realtime, SSR Auth)
- **Mapping & Routing:** MapLibre GL JS, PMTiles, OpenStreetMap Nominatim, OSRM

## Local Setup

1. Copy environment template and populate credentials:
   ```bash
   cp .env.local.example .env.local
   ```
2. Run the SQL scripts inside `supabase/` in your Supabase SQL Editor (`schema.sql`, `seed.sql`, `migrate_godl_hospitals.sql`, `migrate_real_locations.sql`, `migrate_auth.sql`).
3. Provision local test accounts and Login IDs:
   ```bash
   node scripts/seed-auth-users.mjs
   ```
4. Install dependencies and start the server:
   ```bash
   npm install
   npm run dev
   ```
5. Optional end-to-end verification against `http://localhost:3000`:
   ```bash
   node scripts/test-flow.mjs
   ```
