/**
 * Official GODL-India (data.gov.in / AIKosh / NHP) Hospital Directory Importer.
 * Usage:
 *   node scripts/import-godl.mjs <path-to-csv-or-geojson> [--state="Tamil Nadu"] [--limit=200]
 *
 * Outputs:
 *   - data/hospitals.godl.json
 *   - supabase/seed_godl_hospitals.sql
 */

import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const args = argv.slice(2);
  let filePath = null;
  let stateFilter = null;
  let limit = 200;

  for (const arg of args) {
    if (arg.startsWith('--state=')) {
      stateFilter = arg.slice('--state='.length).replace(/^"|"$/g, '').trim();
    } else if (arg.startsWith('--limit=')) {
      const n = Number(arg.slice('--limit='.length));
      if (Number.isFinite(n) && n > 0) limit = n;
    } else if (!arg.startsWith('--') && !filePath) {
      filePath = arg;
    }
  }
  return { filePath, stateFilter, limit };
}

function parseCsvLine(line) {
  const cells = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]);
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const values = parseCsvLine(lines[i]);
    const obj = {};
    for (let j = 0; j < headers.length; j++) {
      obj[headers[j]] = values[j] ?? '';
    }
    rows.push(obj);
  }
  return rows;
}

function pickField(record, candidates) {
  const keys = Object.keys(record);
  for (const cand of candidates) {
    const exact = record[cand];
    if (exact !== undefined && exact !== null && String(exact).trim() !== '') {
      return String(exact).trim();
    }
    const lowerKey = keys.find((k) => k.toLowerCase() === cand.toLowerCase());
    if (lowerKey && record[lowerKey] !== undefined && String(record[lowerKey]).trim() !== '') {
      return String(record[lowerKey]).trim();
    }
  }
  return '';
}

function extractCoordinates(record, geometry) {
  if (geometry && Array.isArray(geometry.coordinates) && geometry.coordinates.length >= 2) {
    const [lng, lat] = geometry.coordinates;
    if (Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))) {
      return { lat: Number(lat), lng: Number(lng) };
    }
  }

  const latRaw = pickField(record, ['Latitude', 'lat', 'LAT']);
  const lngRaw = pickField(record, ['Longitude', 'lng', 'lon', 'LNG', 'LON']);
  if (latRaw && lngRaw) {
    const lat = Number(latRaw);
    const lng = Number(lngRaw);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  }

  const combined = pickField(record, ['Location_Coordinates', 'Coordinates', 'location']);
  if (combined) {
    const parts = combined.split(/[,\s]+/).map(Number);
    if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      return { lat: parts[0], lng: parts[1] };
    }
  }
  return null;
}

function inferCapabilitiesAndTier(rawCategory, rawSpecialties, rawFacilities, name) {
  const text = `${rawSpecialties} ${rawFacilities} ${name}`.toLowerCase();
  const isPublic = /public|govt|government|phc|chc|district hospital|medical college.*govt/i.test(
    `${rawCategory} ${name}`
  );
  const category = isPublic ? 'Public' : 'Private';

  const caps = new Set(['basic_er']);
  if (/oxygen|icu|ventilator|emergency|casualty|multi|medical college/i.test(text)) {
    caps.add('oxygen');
  }
  if (/icu|intensive|critical care|trauma|medical college/i.test(text)) {
    caps.add('icu');
  }
  if (/blood|blood bank|transfusion|trauma|medical college/i.test(text)) {
    caps.add('blood_bank');
  }
  if (/trauma|orthop|surgery|surgeon|emergency|medical college/i.test(text)) {
    caps.add('trauma_surgeon');
  }
  if (/ct|scan|radiology|imaging|diagnostic|medical college/i.test(text)) {
    caps.add('ct_scan');
  }
  if (/neuro|brain|spine|head/i.test(text)) {
    caps.add('neurosurgery');
  }

  const isGovtTrauma =
    isPublic &&
    (/trauma|medical college|general hospital|district hospital/i.test(text) ||
      caps.has('trauma_surgeon'));

  let facilityTier = 'multi_specialty';
  if (isGovtTrauma) {
    facilityTier = 'govt_trauma';
  } else if (/primary health|phc|clinic|dispensary|sub-center/i.test(text)) {
    facilityTier = 'clinic';
  } else if (caps.has('neurosurgery') && caps.has('icu') && caps.has('trauma_surgeon')) {
    facilityTier = 'tertiary_trauma';
  }

  return {
    category,
    facility_tier: facilityTier,
    is_govt_trauma: isGovtTrauma,
    capabilities: Array.from(caps),
  };
}

function sqlStr(val) {
  if (val === null || val === undefined) return 'NULL';
  return `'${String(val).replace(/'/g, "''")}'`;
}

function sqlTextArray(arr) {
  if (!arr || arr.length === 0) return `'{}'::text[]`;
  const items = arr.map((s) => sqlStr(s)).join(', ');
  return `ARRAY[${items}]`;
}

function main() {
  const { filePath, stateFilter, limit } = parseArgs(process.argv);
  if (!filePath) {
    console.error(
      'Usage: node scripts/import-godl.mjs <path-to-csv-or-geojson> [--state="Tamil Nadu"] [--limit=200]'
    );
    process.exit(1);
  }

  const absPath = path.resolve(process.cwd(), filePath);
  const raw = fs.readFileSync(absPath, 'utf8');
  const ext = path.extname(absPath).toLowerCase();

  let records = [];
  if (ext === '.geojson' || ext === '.json') {
    const parsed = JSON.parse(raw);
    const features = parsed.features ?? (Array.isArray(parsed) ? parsed : []);
    records = features.map((f) => ({
      props: f.properties ?? f,
      geometry: f.geometry ?? null,
    }));
  } else {
    records = parseCsv(raw).map((row) => ({ props: row, geometry: null }));
  }

  const normalized = [];
  const seenNin = new Set();

  for (let idx = 0; idx < records.length; idx++) {
    if (normalized.length >= limit) break;
    const { props, geometry } = records[idx];

    const state = pickField(props, ['State', 'state', 'State_Name']);
    if (stateFilter && state.toLowerCase() !== stateFilter.toLowerCase()) {
      continue;
    }

    const name = pickField(props, ['Hospital_Name', 'name', 'Facility_Name', 'HOSP_NAME']);
    const coords = extractCoordinates(props, geometry);
    if (!name || !coords) continue;

    const rawNin = pickField(props, ['nin_id', 'NIN_ID', 'Sr_No', 'id']);
    const ninId = rawNin || `GODL-${String(idx + 1).padStart(5, '0')}`;
    if (seenNin.has(ninId)) continue;
    seenNin.add(ninId);

    const rawCat = pickField(props, ['Hospital_Category', 'category', 'Ownership']);
    const rawSpec = pickField(props, ['Specialties', 'specialties', 'Specializations']);
    const rawFac = pickField(props, ['Facilities', 'facilities', 'capabilities']);
    const phone =
      pickField(props, ['Emergency_Num', 'Telephone', 'Mobile_Number', 'phone']) ||
      null;
    const address =
      pickField(props, ['Address_Original_First_Line', 'address', 'Address']) ||
      null;
    const district = pickField(props, ['District', 'district']) || null;

    const inferred = inferCapabilitiesAndTier(rawCat, rawSpec, rawFac, name);

    normalized.push({
      nin_id: ninId,
      name,
      category: inferred.category,
      facility_tier: inferred.facility_tier,
      address,
      district,
      state: state || stateFilter || 'India',
      phone,
      lat: coords.lat,
      lng: coords.lng,
      capabilities: inferred.capabilities,
      is_govt_trauma: inferred.is_govt_trauma,
      data_source: 'godl_static',
      license: 'GODL-India (NDSAP)',
    });
  }

  const outJsonPath = path.resolve(process.cwd(), 'data/hospitals.godl.json');
  fs.mkdirSync(path.dirname(outJsonPath), { recursive: true });
  fs.writeFileSync(outJsonPath, JSON.stringify(normalized, null, 2) + '\n', 'utf8');

  const sqlRows = normalized
    .map(
      (h) => `  (
    ${sqlStr(h.nin_id)},
    ${sqlStr(h.name)},
    ${sqlStr(h.category)},
    ${sqlStr(h.facility_tier)},
    ${sqlStr(h.address)},
    ${sqlStr(h.district)},
    ${sqlStr(h.phone)},
    ${h.lat},
    ${h.lng},
    ${h.is_govt_trauma},
    ${sqlTextArray(h.capabilities)},
    ${sqlStr(h.data_source)},
    true,
    ${h.capabilities.includes('icu')},
    ${h.capabilities.includes('oxygen')},
    ${h.capabilities.includes('blood_bank')}
  )`
    )
    .join(',\n');

  const sqlContent = `-- Generated by scripts/import-godl.mjs (${normalized.length} hospitals)
-- License: GODL-India (NDSAP)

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
${sqlRows}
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
  data_source = EXCLUDED.data_source;
`;

  const outSqlPath = path.resolve(process.cwd(), 'supabase/seed_godl_hospitals.sql');
  fs.writeFileSync(outSqlPath, sqlContent, 'utf8');

  console.log(`Imported ${normalized.length} hospitals.`);
  console.log(`- JSON: ${outJsonPath}`);
  console.log(`- SQL:  ${outSqlPath}`);
}

main();
