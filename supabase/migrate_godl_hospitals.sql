-- Pulse GODL-India Hospital Directory Migration
-- Run this in the Supabase SQL Editor to upgrade `hospitals` with NHP/GODL fields
-- and replace placeholder hospitals with 15 real Chennai–NH45–Chengalpattu hospitals.

-- 1. Safely add GODL / NHP columns
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS nin_id text UNIQUE;
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS category text DEFAULT 'Private';
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS address text;
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS phone text;
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS district text;
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS data_source text DEFAULT 'godl_static'
  CHECK (data_source IN ('verified_partner', 'godl_static'));
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS facility_tier text DEFAULT 'multi_specialty'
  CHECK (facility_tier IN ('govt_trauma', 'tertiary_trauma', 'multi_specialty', 'clinic'));

-- 2. Clear foreign-key references on closed/cancelled incidents & old placeholder hospitals
UPDATE incidents
SET active_hospital_id = NULL,
    hospital_candidates = '{}'
WHERE status IN ('CLOSED', 'CANCELLED')
   OR active_hospital_id IN (SELECT id FROM hospitals WHERE nin_id IS NULL);

DELETE FROM hospitals WHERE nin_id IS NULL;

-- 3. Upsert 15 real Chennai–Tambaram–Kattankulathur–Chengalpattu NH45 hospitals
INSERT INTO hospitals (
  nin_id,
  name,
  category,
  facility_tier,
  address,
  district,
  phone,
  lat,
  lng,
  is_govt_trauma,
  capabilities,
  data_source,
  accepting_trauma,
  icu_available,
  oxygen_available,
  blood_bank_available
) VALUES
  (
    'TN-NH45-NIN-001',
    'SRM Medical College Hospital & Research Centre',
    'Private',
    'tertiary_trauma',
    'SRM Nagar, Potheri, Kattankulathur, NH45',
    'Chengalpattu',
    '+91-44-47432345',
    12.8235,
    80.0453,
    false,
    ARRAY['basic_er', 'oxygen', 'icu', 'blood_bank', 'trauma_surgeon', 'ct_scan', 'neurosurgery'],
    'verified_partner',
    true, true, true, true
  ),
  (
    'TN-NH45-NIN-002',
    'Chengalpattu Government Medical College Hospital',
    'Public',
    'govt_trauma',
    'GST Road, NH45, Chengalpattu',
    'Chengalpattu',
    '+91-44-27426566',
    12.6836,
    79.9746,
    true,
    ARRAY['basic_er', 'oxygen', 'icu', 'blood_bank', 'trauma_surgeon', 'ct_scan', 'neurosurgery'],
    'verified_partner',
    true, true, true, true
  ),
  (
    'TN-NH45-NIN-003',
    'Dr. Rela Institute & Medical Centre',
    'Private',
    'tertiary_trauma',
    'No. 7, CLC Works Road, Chromepet',
    'Chengalpattu',
    '+91-44-66667777',
    12.9502,
    80.1355,
    false,
    ARRAY['basic_er', 'oxygen', 'icu', 'blood_bank', 'trauma_surgeon', 'ct_scan', 'neurosurgery'],
    'verified_partner',
    true, true, true, true
  ),
  (
    'TN-NH45-NIN-004',
    'Hindu Mission Hospital',
    'Private',
    'multi_specialty',
    '103, GST Road, Tambaram West',
    'Chengalpattu',
    '+91-44-22262244',
    12.9248,
    80.1149,
    false,
    ARRAY['basic_er', 'oxygen', 'icu', 'blood_bank', 'trauma_surgeon', 'ct_scan'],
    'verified_partner',
    true, true, true, true
  ),
  (
    'TN-NH45-NIN-005',
    'Chromepet Government General Hospital',
    'Public',
    'govt_trauma',
    'GST Road, Chromepet',
    'Chengalpattu',
    '+91-44-22382311',
    12.9537,
    80.1432,
    true,
    ARRAY['basic_er', 'oxygen', 'icu', 'blood_bank', 'trauma_surgeon', 'ct_scan'],
    'godl_static',
    true, true, true, true
  ),
  (
    'TN-NH45-NIN-006',
    'Deepam Hospital Tambaram',
    'Private',
    'multi_specialty',
    '327, Muthuranga Mudali Street, Tambaram West',
    'Chengalpattu',
    '+91-44-22265000',
    12.9296,
    80.1157,
    false,
    ARRAY['basic_er', 'oxygen', 'icu', 'ct_scan'],
    'godl_static',
    true, true, true, false
  ),
  (
    'TN-NH45-NIN-007',
    'Tagore Medical College & Hospital',
    'Private',
    'tertiary_trauma',
    'Rathinamangalam, Vandalur–Kelambakkam Road',
    'Chengalpattu',
    '+91-44-30101111',
    12.8669,
    80.1251,
    false,
    ARRAY['basic_er', 'oxygen', 'icu', 'blood_bank', 'trauma_surgeon', 'ct_scan', 'neurosurgery'],
    'godl_static',
    true, true, true, true
  ),
  (
    'TN-NH45-NIN-008',
    'JSP Hospital Guduvanchery',
    'Private',
    'multi_specialty',
    'No. 46, GST Road, Guduvanchery',
    'Chengalpattu',
    '+91-44-27462233',
    12.8458,
    80.0604,
    false,
    ARRAY['basic_er', 'oxygen', 'icu', 'ct_scan'],
    'godl_static',
    true, true, true, false
  ),
  (
    'TN-NH45-NIN-009',
    'Rajiv Gandhi Government General Hospital',
    'Public',
    'govt_trauma',
    'EVR Periyar Salai, Park Town, Chennai',
    'Chennai',
    '+91-44-25305000',
    13.0815,
    80.2772,
    true,
    ARRAY['basic_er', 'oxygen', 'icu', 'blood_bank', 'trauma_surgeon', 'ct_scan', 'neurosurgery'],
    'verified_partner',
    true, true, true, true
  ),
  (
    'TN-NH45-NIN-010',
    'MIOT International Hospital',
    'Private',
    'tertiary_trauma',
    '4/112, Mount Poonamallee Road, Manapakkam, Chennai',
    'Chennai',
    '+91-44-42002288',
    13.0211,
    80.1845,
    false,
    ARRAY['basic_er', 'oxygen', 'icu', 'blood_bank', 'trauma_surgeon', 'ct_scan', 'neurosurgery'],
    'verified_partner',
    true, true, true, true
  ),
  (
    'TN-NH45-NIN-011',
    'Gleneagles Global Health City',
    'Private',
    'tertiary_trauma',
    '439, Cheran Nagar, Perumbakkam, Chennai',
    'Chennai',
    '+91-44-44777000',
    12.8989,
    80.2072,
    false,
    ARRAY['basic_er', 'oxygen', 'icu', 'blood_bank', 'trauma_surgeon', 'ct_scan', 'neurosurgery'],
    'godl_static',
    true, true, true, true
  ),
  (
    'TN-NH45-NIN-012',
    'Dr. Kamakshi Memorial Hospital',
    'Private',
    'multi_specialty',
    'No. 1, Radial Road, Pallikaranai, Chennai',
    'Chennai',
    '+91-44-66300300',
    12.9522,
    80.2094,
    false,
    ARRAY['basic_er', 'oxygen', 'icu', 'blood_bank', 'trauma_surgeon', 'ct_scan'],
    'godl_static',
    true, true, true, true
  ),
  (
    'TN-NH45-NIN-013',
    'Apollo Speciality Hospital OMR',
    'Private',
    'tertiary_trauma',
    '5/639, Old Mahabalipuram Road, Perungudi, Chennai',
    'Chennai',
    '+91-44-33221111',
    12.9665,
    80.2469,
    false,
    ARRAY['basic_er', 'oxygen', 'icu', 'blood_bank', 'trauma_surgeon', 'ct_scan', 'neurosurgery'],
    'godl_static',
    true, true, true, true
  ),
  (
    'TN-NH45-NIN-014',
    'Maraimalai Nagar Primary Health Centre',
    'Public',
    'clinic',
    'NH45 GST Road, Maraimalai Nagar',
    'Chengalpattu',
    '+91-44-27452108',
    12.7928,
    80.0252,
    false,
    ARRAY['basic_er', 'oxygen'],
    'godl_static',
    true, false, true, false
  ),
  (
    'TN-NH45-NIN-015',
    'Guduvanchery Urban Primary Health Centre',
    'Public',
    'clinic',
    'Nellikuppam Road, Guduvanchery',
    'Chengalpattu',
    '+91-44-27464108',
    12.8431,
    80.0628,
    false,
    ARRAY['basic_er'],
    'godl_static',
    true, false, false, false
  )
ON CONFLICT (nin_id) DO UPDATE SET
  name = EXCLUDED.name,
  category = EXCLUDED.category,
  facility_tier = EXCLUDED.facility_tier,
  address = EXCLUDED.address,
  district = EXCLUDED.district,
  phone = EXCLUDED.phone,
  lat = EXCLUDED.lat,
  lng = EXCLUDED.lng,
  is_govt_trauma = EXCLUDED.is_govt_trauma,
  capabilities = EXCLUDED.capabilities,
  data_source = EXCLUDED.data_source,
  accepting_trauma = EXCLUDED.accepting_trauma,
  icu_available = EXCLUDED.icu_available,
  oxygen_available = EXCLUDED.oxygen_available,
  blood_bank_available = EXCLUDED.blood_bank_available;
