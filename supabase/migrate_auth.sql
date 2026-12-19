-- Pulse Production Auth, RBAC, and Tightened RLS Migration
-- Run this in the Supabase SQL Editor.

-- 1. User Accounts (authoritative server-managed role bindings; never rely on client user_metadata)
CREATE TABLE IF NOT EXISTS public.user_accounts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  full_name text NOT NULL,
  role text NOT NULL CHECK (role IN ('rider', 'paramedic', 'dispatcher', 'hospital')),
  badge_id text,
  profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ambulance_id uuid REFERENCES public.ambulances(id) ON DELETE SET NULL,
  hospital_id uuid REFERENCES public.hospitals(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Track incident creator for rider ownership checks
ALTER TABLE public.incidents
  ADD COLUMN IF NOT EXISTS created_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

-- 3. Enable RLS on user_accounts (self-SELECT only; mutations strictly via service-role APIs)
ALTER TABLE public.user_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users_select_own_account" ON public.user_accounts;
CREATE POLICY "users_select_own_account"
  ON public.user_accounts FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- 4. Tighten RLS on operational & clinical tables (drop open anon policies)
DROP POLICY IF EXISTS "demo_anon_select_incidents" ON public.incidents;
DROP POLICY IF EXISTS "demo_anon_select_hospitals" ON public.hospitals;
DROP POLICY IF EXISTS "demo_anon_select_ambulances" ON public.ambulances;

DROP POLICY IF EXISTS "authenticated_select_incidents" ON public.incidents;
CREATE POLICY "authenticated_select_incidents"
  ON public.incidents FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "authenticated_select_hospitals" ON public.hospitals;
CREATE POLICY "authenticated_select_hospitals"
  ON public.hospitals FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "authenticated_select_ambulances" ON public.ambulances;
CREATE POLICY "authenticated_select_ambulances"
  ON public.ambulances FOR SELECT
  TO authenticated
  USING (true);

-- 5. Profiles: allow authenticated riders to read ONLY their own linked profile;
--    all cross-role clinical profile lookups & profile_access_logs remain server-only.
DROP POLICY IF EXISTS "riders_select_own_profile" ON public.profiles;
CREATE POLICY "riders_select_own_profile"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (
    id IN (
      SELECT profile_id FROM public.user_accounts WHERE user_id = auth.uid()
    )
  );
