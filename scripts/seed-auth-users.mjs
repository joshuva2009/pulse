import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) {
    throw new Error('.env.local not found in project root');
  }
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    let value = trimmed.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

function padRight(text, len) {
  const str = String(text ?? '');
  return str.length >= len ? str : str + ' '.repeat(len - str.length);
}

function printDirectoryTable(rows, password) {
  const cols = [
    { key: 'role', header: 'Role', min: 10 },
    { key: 'login_id', header: 'Login ID', min: 14 },
    { key: 'email', header: 'Email', min: 25 },
    { key: 'linked', header: 'Linked Facility / Unit', min: 44 },
    { key: 'password', header: 'Password', min: 15 },
  ];

  const data = rows.map((r) => ({
    role: r.role.toUpperCase(),
    login_id: r.login_id,
    email: r.email,
    linked: r.linked,
    password,
  }));

  const widths = cols.map((c) =>
    Math.max(c.min, c.header.length, ...data.map((d) => String(d[c.key]).length))
  );

  const sep = '+-' + widths.map((w) => '-'.repeat(w)).join('-+-') + '-+';
  const formatRow = (obj) =>
    '| ' +
    cols.map((c, i) => padRight(obj[c.key], widths[i])).join(' | ') +
    ' |';

  const headerObj = Object.fromEntries(cols.map((c) => [c.key, c.header]));

  console.log('\n' + sep);
  console.log(formatRow(headerObj));
  console.log(sep);
  for (const row of data) {
    console.log(formatRow(row));
  }
  console.log(sep + '\n');
}

async function main() {
  loadEnvLocal();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SECRET_KEY;
  if (!supabaseUrl || !serviceKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY in .env.local');
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  const DEMO_PASSWORD = process.env.PULSE_DEMO_PASSWORD || 'PulseDemo#2026';

  const { error: schemaCheckError } = await supabaseAdmin
    .from('user_accounts')
    .select('user_id')
    .limit(1);

  if (schemaCheckError) {
    throw new Error(
      `user_accounts check failed (${schemaCheckError.message}). Run supabase/migrate_auth.sql in Supabase SQL Editor first.`
    );
  }

  // 1. Load all demo rider profiles (NFC-*, excluding live user registrations NFC-USR-*)
  const { data: profiles, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('id, full_name, nfc_uid')
    .like('nfc_uid', 'NFC-%')
    .not('nfc_uid', 'like', 'NFC-USR-%')
    .order('nfc_uid', { ascending: true });

  if (profileError || !profiles || profiles.length === 0) {
    throw new Error(
      `Could not find demo profiles: ${profileError?.message ?? 'none found'}. Run supabase/seed.sql first.`
    );
  }

  // 2. Load all hospitals ordered by nin_id
  const { data: hospitals, error: hospError } = await supabaseAdmin
    .from('hospitals')
    .select('id, name, nin_id, district, category, facility_tier')
    .order('nin_id', { ascending: true, nullsFirst: false })
    .order('name', { ascending: true });

  if (hospError || !hospitals || hospitals.length === 0) {
    throw new Error(
      `Could not find seeded hospitals: ${hospError?.message ?? 'none found'}. Run supabase/migrate_godl_hospitals.sql first.`
    );
  }

  // 3. Load all ambulances ordered by code
  const { data: ambulances, error: ambError } = await supabaseAdmin
    .from('ambulances')
    .select('id, code, driver_name')
    .order('code', { ascending: true });

  if (ambError || !ambulances || ambulances.length === 0) {
    throw new Error(
      `Could not find seeded ambulances: ${ambError?.message ?? 'none found'}. Run supabase/seed.sql first.`
    );
  }

  // 4. List existing auth users once for idempotent create/update
  const { data: userListData, error: listError } =
    await supabaseAdmin.auth.admin.listUsers({
      page: 1,
      perPage: 1000,
    });

  if (listError) {
    throw new Error(`Failed to list auth users: ${listError.message}`);
  }

  const existingByEmail = new Map(
    (userListData?.users ?? [])
      .filter((u) => u.email)
      .map((u) => [u.email.toLowerCase(), u])
  );

  const seedAccounts = [];

  // A) Riders
  let extraRiderCounter = 4;
  for (const prof of profiles) {
    const nfc = prof.nfc_uid ?? '';
    let email;
    let badgeId;

    if (nfc === 'NFC-CRIT-02') {
      email = 'rider@pulse.app';
      badgeId = 'RDR-CRIT-02';
    } else if (nfc === 'NFC-STABLE-01') {
      email = 'rider1@pulse.app';
      badgeId = 'RDR-01';
    } else if (nfc === 'NFC-BLEED-03') {
      email = 'rider3@pulse.app';
      badgeId = 'RDR-03';
    } else {
      const idx = String(extraRiderCounter++).padStart(2, '0');
      email = `rider${extraRiderCounter - 1}@pulse.app`;
      badgeId = `RDR-${idx}`;
    }

    seedAccounts.push({
      email,
      full_name: prof.full_name,
      role: 'rider',
      badge_id: badgeId,
      profile_id: prof.id,
      ambulance_id: null,
      hospital_id: null,
      label: prof.full_name,
      subtitle: `${nfc} · Demo Rider`,
      linked: `${prof.full_name} (${nfc})`,
    });
  }

  // B) Dispatchers (2 CAD stations)
  seedAccounts.push(
    {
      email: 'dispatcher@pulse.app',
      full_name: 'Karthik Subramanian (108 CAD)',
      role: 'dispatcher',
      badge_id: 'DISP-NH45-01',
      profile_id: null,
      ambulance_id: null,
      hospital_id: null,
      label: '108 CAD Station 01',
      subtitle: 'NH45 North Sector · Karthik Subramanian',
      linked: '108 CAD North Sector',
    },
    {
      email: 'dispatcher2@pulse.app',
      full_name: 'Divya Natarajan (108 CAD)',
      role: 'dispatcher',
      badge_id: 'DISP-NH45-02',
      profile_id: null,
      ambulance_id: null,
      hospital_id: null,
      label: '108 CAD Station 02',
      subtitle: 'Chengalpattu Sector · Divya Natarajan',
      linked: '108 CAD Chengalpattu Sector',
    }
  );

  // C) Ambulances / Paramedics (one account per unit)
  ambulances.forEach((amb, index) => {
    const isFirst = index === 0 || amb.code === 'TN-108-NH45-01';
    const email = isFirst ? 'paramedic@pulse.app' : `paramedic${index + 1}@pulse.app`;
    const badgeId = isFirst ? 'EMT-TN-402' : `EMT-TN-${402 + index}`;
    const fullName = isFirst
      ? `Arun Prakash (${amb.code})`
      : `${amb.driver_name} (${amb.code})`;

    seedAccounts.push({
      email,
      full_name: fullName,
      role: 'paramedic',
      badge_id: badgeId,
      profile_id: null,
      ambulance_id: amb.id,
      hospital_id: null,
      label: amb.code,
      subtitle: `Unit Crew: ${amb.driver_name}`,
      linked: `${amb.code} (${amb.driver_name})`,
    });
  });

  // D) All Hospitals (preserving hospital@pulse.app -> NIN-001 and hospital2@pulse.app -> NIN-007)
  hospitals.forEach((hosp, index) => {
    const ninMatch = hosp.nin_id?.match(/NIN-(\d+)$/i);
    const ninSuffix = ninMatch
      ? ninMatch[1].padStart(3, '0')
      : String(index + 1).padStart(3, '0');

    let email;
    if (hosp.nin_id === 'TN-NH45-NIN-001') {
      email = 'hospital@pulse.app';
    } else if (hosp.nin_id === 'TN-NH45-NIN-007') {
      email = 'hospital2@pulse.app';
    } else {
      email = `er-nin-${ninSuffix.toLowerCase()}@pulse.app`;
    }

    const badgeId = `ER-NIN-${ninSuffix.toUpperCase()}`;
    const tierLabel = (hosp.facility_tier ?? 'hospital').replace(/_/g, ' ').toUpperCase();

    seedAccounts.push({
      email,
      full_name: `Duty ER Officer — ${hosp.name}`,
      role: 'hospital',
      badge_id: badgeId,
      profile_id: null,
      ambulance_id: null,
      hospital_id: hosp.id,
      label: hosp.name,
      subtitle: `${hosp.district ?? 'NH45'} · ${hosp.category ?? 'Hospital'} · ${tierLabel}`,
      linked: `${hosp.name} (${hosp.nin_id ?? badgeId})`,
    });
  });

  console.log(`Provisioning ${seedAccounts.length} Pulse Supabase Auth accounts...`);

  let createdCount = 0;
  let updatedCount = 0;

  for (const spec of seedAccounts) {
    const emailKey = spec.email.toLowerCase();
    let authUser = existingByEmail.get(emailKey);

    if (!authUser) {
      const { data: created, error: createErr } =
        await supabaseAdmin.auth.admin.createUser({
          email: spec.email,
          password: DEMO_PASSWORD,
          email_confirm: true,
          user_metadata: {
            full_name: spec.full_name,
            role: spec.role,
          },
        });
      if (createErr || !created.user) {
        throw new Error(
          `Failed creating auth user ${spec.email}: ${createErr?.message}`
        );
      }
      authUser = created.user;
      existingByEmail.set(emailKey, authUser);
      createdCount += 1;
    } else {
      const { error: updateErr } =
        await supabaseAdmin.auth.admin.updateUserById(authUser.id, {
          password: DEMO_PASSWORD,
          email_confirm: true,
          user_metadata: {
            full_name: spec.full_name,
            role: spec.role,
          },
        });
      if (updateErr) {
        throw new Error(
          `Failed updating auth user ${spec.email}: ${updateErr.message}`
        );
      }
      updatedCount += 1;
    }

    const { error: upsertErr } = await supabaseAdmin.from('user_accounts').upsert(
      {
        user_id: authUser.id,
        email: spec.email,
        full_name: spec.full_name,
        role: spec.role,
        badge_id: spec.badge_id,
        profile_id: spec.profile_id,
        ambulance_id: spec.ambulance_id,
        hospital_id: spec.hospital_id,
      },
      { onConflict: 'user_id' }
    );

    if (upsertErr) {
      throw new Error(
        `Failed upserting user_accounts for ${spec.email}: ${upsertErr.message}`
      );
    }
  }

  // Write non-sensitive public directory JSON (ZERO passwords, ZERO medical PHI)
  const directoryEntries = seedAccounts.map((s) => ({
    role: s.role,
    login_id: s.badge_id,
    email: s.email,
    label: s.label,
    subtitle: s.subtitle,
  }));

  const dirPath = path.resolve(process.cwd(), 'public', 'demo-directory.json');
  fs.mkdirSync(path.dirname(dirPath), { recursive: true });
  fs.writeFileSync(
    dirPath,
    JSON.stringify({ entries: directoryEntries }, null, 2) + '\n',
    'utf8'
  );

  console.log(
    `\nSeed complete: ${createdCount} created, ${updatedCount} updated (${seedAccounts.length} total accounts).`
  );
  console.log(`Directory saved to public/demo-directory.json (non-sensitive fields only).`);

  printDirectoryTable(
    seedAccounts.map((s) => ({
      role: s.role,
      login_id: s.badge_id,
      email: s.email,
      linked: s.linked,
    })),
    DEMO_PASSWORD
  );
}

main().catch((err) => {
  console.error('\nSeed failed:', err.message);
  process.exit(1);
});
