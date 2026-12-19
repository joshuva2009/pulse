-- Pulse Emergency Response Database Schema
-- Run this in the Supabase SQL Editor before running supabase/seed.sql.

-- 1. Patient Profiles (sensitive PII/PHI - accessed ONLY via server secret key API routes)
CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL,
  dob date NOT NULL,
  blood_group text NOT NULL,
  allergies text[] NOT NULL DEFAULT '{}',
  contraindicated_meds text[] NOT NULL DEFAULT '{}',
  emergency_contact text NOT NULL,
  nfc_uid text UNIQUE,
  consent_granted_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Hospitals
CREATE TABLE IF NOT EXISTS hospitals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nin_id text UNIQUE,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'Private',
  facility_tier text NOT NULL DEFAULT 'multi_specialty' CHECK (
    facility_tier IN ('govt_trauma', 'tertiary_trauma', 'multi_specialty', 'clinic')
  ),
  address text,
  district text,
  phone text,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  is_govt_trauma boolean NOT NULL DEFAULT false,
  capabilities text[] NOT NULL DEFAULT '{}',
  data_source text NOT NULL DEFAULT 'godl_static' CHECK (
    data_source IN ('verified_partner', 'godl_static')
  ),
  accepting_trauma boolean NOT NULL DEFAULT true,
  icu_available boolean NOT NULL DEFAULT true,
  oxygen_available boolean NOT NULL DEFAULT true,
  blood_bank_available boolean NOT NULL DEFAULT true
);

-- 3. 108 Ambulances
CREATE TABLE IF NOT EXISTS ambulances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  driver_name text NOT NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'busy'))
);

-- 4. Incidents
CREATE TABLE IF NOT EXISTS incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid REFERENCES profiles(id),
  created_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ambulance_id uuid REFERENCES ambulances(id),
  incident_code char(6) UNIQUE,
  code_expires_at timestamptz,
  status text NOT NULL DEFAULT 'PRE_ALERT' CHECK (
    status IN (
      'PRE_ALERT',
      'CANCELLED',
      'DISPATCHED',
      'ASSIGNED',
      'IDENTIFIED',
      'ROUTING',
      'REROUTED',
      'LOCKED',
      'FALLBACK_TRAUMA',
      'CLOSED'
    )
  ),
  intake_mode text CHECK (intake_mode IN ('nfc', 'code', 'manual')),
  crash_lat double precision NOT NULL,
  crash_lng double precision NOT NULL,
  crash_address text,
  vitals jsonb,
  manual_patient jsonb,
  required_capabilities text[] NOT NULL DEFAULT '{}',
  hospital_candidates uuid[] NOT NULL DEFAULT '{}',
  candidate_index int NOT NULL DEFAULT 0,
  active_hospital_id uuid REFERENCES hospitals(id),
  reject_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Profile Access Audit Logs (accessed ONLY via server secret key API routes)
CREATE TABLE IF NOT EXISTS profile_access_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id uuid NOT NULL REFERENCES incidents(id),
  profile_id uuid NOT NULL REFERENCES profiles(id),
  accessed_by text NOT NULL,
  method text NOT NULL CHECK (method IN ('nfc', 'code', 'dispatch_push')),
  accessed_at timestamptz NOT NULL DEFAULT now()
);

-- 6. User Accounts (server-managed RBAC role bindings)
CREATE TABLE IF NOT EXISTS user_accounts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  full_name text NOT NULL,
  role text NOT NULL CHECK (role IN ('rider', 'paramedic', 'dispatcher', 'hospital')),
  badge_id text,
  profile_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  ambulance_id uuid REFERENCES ambulances(id) ON DELETE SET NULL,
  hospital_id uuid REFERENCES hospitals(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Automatically maintain updated_at on incidents
CREATE OR REPLACE FUNCTION update_incidents_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_incidents_updated_at ON incidents;
CREATE TRIGGER trg_incidents_updated_at
  BEFORE UPDATE ON incidents
  FOR EACH ROW
  EXECUTE FUNCTION update_incidents_updated_at();

-- Enable Supabase Realtime on incidents and hospitals
ALTER PUBLICATION supabase_realtime ADD TABLE incidents, hospitals;

-- Enable Row Level Security on all tables
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitals ENABLE ROW LEVEL SECURITY;
ALTER TABLE ambulances ENABLE ROW LEVEL SECURITY;
ALTER TABLE incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE profile_access_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_accounts ENABLE ROW LEVEL SECURITY;

-- Tightened authenticated-only policies (no open anon access)
CREATE POLICY "users_select_own_account"
  ON user_accounts FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "authenticated_select_incidents"
  ON incidents FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "authenticated_select_hospitals"
  ON hospitals FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "authenticated_select_ambulances"
  ON ambulances FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "riders_select_own_profile"
  ON profiles FOR SELECT
  TO authenticated
  USING (
    id IN (
      SELECT profile_id FROM user_accounts WHERE user_id = auth.uid()
    )
  );

-- Note: `profile_access_logs` intentionally has NO anon or authenticated policies;
-- it is accessible only via server-side API routes using SUPABASE_SECRET_KEY.
