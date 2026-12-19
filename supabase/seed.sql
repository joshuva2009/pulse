-- Pulse Sample Demo Seed Data
-- NOTE: All patients, hospitals, and ambulances below are fictional/sample demo data
-- positioned along the Chennai–Chengalpattu NH45 (GST Road) corridor for testing.

-- 1. Demo Patients (3 profiles)
INSERT INTO profiles (
  full_name,
  dob,
  blood_group,
  allergies,
  contraindicated_meds,
  emergency_contact,
  nfc_uid
) VALUES
  (
    'Karthik Subramanian',
    '1996-04-12',
    'A+',
    '{}',
    '{}',
    'Priya Subramanian (+91-98400-11223)',
    'NFC-STABLE-01'
  ),
  (
    'Vikramaditya Nair',
    '1989-11-03',
    'O-',
    ARRAY['Succinylcholine', 'Latex'],
    ARRAY['Succinylcholine', 'NSAIDs'],
    'Meera Nair (+91-98401-44556)',
    'NFC-CRIT-02'
  ),
  (
    'Ananya Sundaram',
    '1974-08-21',
    'B+',
    ARRAY['Penicillin'],
    ARRAY['Warfarin', 'Clopidogrel (active blood thinners)'],
    'Raghav Sundaram (+91-98402-77889)',
    'NFC-BLEED-03'
  )
ON CONFLICT (nfc_uid) DO NOTHING;

-- 2. Sample Demo Hospitals along the Chennai–Chengalpattu NH45 corridor (10 hospitals)
-- Includes: 2 small clinics, 6 multi-specialty hospitals, and 2 Government Trauma Centers.
INSERT INTO hospitals (
  name,
  lat,
  lng,
  is_govt_trauma,
  capabilities,
  accepting_trauma,
  icu_available,
  oxygen_available,
  blood_bank_available
) VALUES
  -- Small Clinic 1 (Guduvancheri)
  (
    'Sri Lakshmi Primary Clinic (Demo)',
    12.8452,
    80.0601,
    false,
    ARRAY['basic_er'],
    true,
    false,
    true,
    false
  ),
  -- Small Clinic 2 (Singaperumal Koil)
  (
    'NH45 Highway First-Aid Clinic (Demo)',
    12.7614,
    80.0029,
    false,
    ARRAY['basic_er'],
    true,
    false,
    true,
    false
  ),
  -- Multi-specialty 1 (Chromepet)
  (
    'Chromepet Multispecialty Hospital (Demo)',
    12.9516,
    80.1462,
    false,
    ARRAY['basic_er', 'oxygen', 'icu', 'ct_scan', 'blood_bank'],
    true,
    true,
    true,
    true
  ),
  -- Multi-specialty 2 (Tambaram)
  (
    'Tambaram MedCentre & Trauma (Demo)',
    12.9249,
    80.1170,
    false,
    ARRAY['basic_er', 'oxygen', 'icu', 'blood_bank', 'trauma_surgeon', 'ct_scan'],
    true,
    true,
    true,
    true
  ),
  -- Multi-specialty 3 (Perungalathur)
  (
    'Perungalathur Care Institute (Demo)',
    12.9052,
    80.0956,
    false,
    ARRAY['basic_er', 'oxygen', 'ct_scan'],
    true,
    false,
    true,
    false
  ),
  -- Multi-specialty 4 (Vandalur)
  (
    'Vandalur Apex Hospital (Demo)',
    12.8926,
    80.0815,
    false,
    ARRAY['basic_er', 'oxygen', 'icu', 'blood_bank', 'trauma_surgeon', 'ct_scan', 'neurosurgery'],
    true,
    true,
    true,
    true
  ),
  -- Multi-specialty 5 (Potheri / Kattankulathur)
  (
    'Kattankulathur Medical Center (Demo)',
    12.8230,
    80.0444,
    false,
    ARRAY['basic_er', 'oxygen', 'icu', 'blood_bank', 'trauma_surgeon', 'ct_scan', 'neurosurgery'],
    true,
    true,
    true,
    true
  ),
  -- Multi-specialty 6 (Maraimalai Nagar)
  (
    'Maraimalai Nagar Critical Care (Demo)',
    12.7928,
    80.0252,
    false,
    ARRAY['basic_er', 'oxygen', 'icu', 'ct_scan'],
    true,
    true,
    true,
    false
  ),
  -- Government Trauma Center 1 (Guindy / Chennai South)
  (
    'Chennai South Govt Trauma Center (Demo)',
    13.0067,
    80.2206,
    true,
    ARRAY['basic_er', 'oxygen', 'icu', 'blood_bank', 'trauma_surgeon', 'ct_scan', 'neurosurgery'],
    true,
    true,
    true,
    true
  ),
  -- Government Trauma Center 2 (Chengalpattu)
  (
    'Chengalpattu Govt Trauma & Medical Center (Demo)',
    12.6921,
    79.9760,
    true,
    ARRAY['basic_er', 'oxygen', 'icu', 'blood_bank', 'trauma_surgeon', 'ct_scan', 'neurosurgery'],
    true,
    true,
    true,
    true
  );

-- 3. Mock 108 Ambulances along NH45 (2 units)
INSERT INTO ambulances (
  code,
  driver_name,
  lat,
  lng,
  status
) VALUES
  (
    'TN-108-NH45-01',
    'Senthil Kumar',
    12.8740,
    80.0710,
    'available'
  ),
  (
    'TN-108-NH45-02',
    'Murugan Vel',
    12.9380,
    80.1290,
    'available'
  )
ON CONFLICT (code) DO NOTHING;
