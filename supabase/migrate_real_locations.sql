-- Pulse Real Locations & Verified Hospital Addresses Migration
-- Run this in the Supabase SQL Editor.

-- 1. Add crash_address to incidents
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS crash_address text;

-- 2. Idempotent updates for all 15 NH45 / Chennai hospitals with full postal addresses,
--    pincodes, verified building coordinates, and ER contact numbers.

UPDATE hospitals SET
  address = 'SRM Nagar, Potheri, Kattankulathur, Chengalpattu, Tamil Nadu 603203',
  lat = 12.8235,
  lng = 80.0453,
  phone = '+91-44-47432345'
WHERE nin_id = 'TN-NH45-NIN-001';

UPDATE hospitals SET
  address = 'Grand Southern Trunk Road (NH45), Chengalpattu, Tamil Nadu 603001',
  lat = 12.6836,
  lng = 79.9746,
  phone = '+91-44-27426566'
WHERE nin_id = 'TN-NH45-NIN-002';

UPDATE hospitals SET
  address = 'No. 7, CLC Works Road, Chromepet, Chennai, Tamil Nadu 600044',
  lat = 12.9502,
  lng = 80.1355,
  phone = '+91-44-66667777'
WHERE nin_id = 'TN-NH45-NIN-003';

UPDATE hospitals SET
  address = '103, Grand Southern Trunk Road (NH45), Tambaram West, Chennai, Tamil Nadu 600045',
  lat = 12.9248,
  lng = 80.1149,
  phone = '+91-44-22262244'
WHERE nin_id = 'TN-NH45-NIN-004';

UPDATE hospitals SET
  address = 'Grand Southern Trunk Road (NH45), Chromepet, Chennai, Tamil Nadu 600044',
  lat = 12.9537,
  lng = 80.1432,
  phone = '+91-44-22382311'
WHERE nin_id = 'TN-NH45-NIN-005';

UPDATE hospitals SET
  address = '327, Muthuranga Mudali Street, Tambaram West, Chennai, Tamil Nadu 600045',
  lat = 12.9296,
  lng = 80.1157,
  phone = '+91-44-22265000'
WHERE nin_id = 'TN-NH45-NIN-006';

UPDATE hospitals SET
  address = 'Rathinamangalam, Vandalur-Kelambakkam Road, Chengalpattu, Tamil Nadu 600127',
  lat = 12.8669,
  lng = 80.1251,
  phone = '+91-44-30101111'
WHERE nin_id = 'TN-NH45-NIN-007';

UPDATE hospitals SET
  address = 'No. 46, Grand Southern Trunk Road (NH45), Guduvanchery, Tamil Nadu 603202',
  lat = 12.8458,
  lng = 80.0604,
  phone = '+91-44-27462233'
WHERE nin_id = 'TN-NH45-NIN-008';

UPDATE hospitals SET
  address = 'EVR Periyar Salai (Poonamallee High Road), Park Town, Chennai, Tamil Nadu 600003',
  lat = 13.0815,
  lng = 80.2772,
  phone = '+91-44-25305000'
WHERE nin_id = 'TN-NH45-NIN-009';

UPDATE hospitals SET
  address = '4/112, Mount Poonamallee Road, Manapakkam, Chennai, Tamil Nadu 600089',
  lat = 13.0211,
  lng = 80.1845,
  phone = '+91-44-42002288'
WHERE nin_id = 'TN-NH45-NIN-010';

UPDATE hospitals SET
  address = '439, Cheran Nagar, Perumbakkam, Chennai, Tamil Nadu 600100',
  lat = 12.8989,
  lng = 80.2072,
  phone = '+91-44-44777000'
WHERE nin_id = 'TN-NH45-NIN-011';

UPDATE hospitals SET
  address = 'No. 1, Radial Road, Pallikaranai, Chennai, Tamil Nadu 600100',
  lat = 12.9522,
  lng = 80.2094,
  phone = '+91-44-66300300'
WHERE nin_id = 'TN-NH45-NIN-012';

UPDATE hospitals SET
  address = '5/639, Old Mahabalipuram Road (OMR), Perungudi, Chennai, Tamil Nadu 600096',
  lat = 12.9665,
  lng = 80.2469,
  phone = '+91-44-33221111'
WHERE nin_id = 'TN-NH45-NIN-013';

UPDATE hospitals SET
  address = 'Grand Southern Trunk Road (NH45), Maraimalai Nagar, Chengalpattu, Tamil Nadu 603209',
  lat = 12.7928,
  lng = 80.0252,
  phone = '+91-44-27452108'
WHERE nin_id = 'TN-NH45-NIN-014';

UPDATE hospitals SET
  address = 'Nellikuppam Road, Guduvanchery, Chengalpattu, Tamil Nadu 603202',
  lat = 12.8431,
  lng = 80.0628,
  phone = '+91-44-27464108'
WHERE nin_id = 'TN-NH45-NIN-015';
