import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const BASE_URL = process.env.PULSE_BASE_URL || 'http://localhost:3000';
const DEMO_PASSWORD = process.env.PULSE_DEMO_PASSWORD || 'PulseDemo#2026';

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

async function reqRaw(method, routePath, { token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${BASE_URL}${routePath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

async function reqOk(method, routePath, { token, body, expectedStatus } = {}) {
  const { status, data } = await reqRaw(method, routePath, { token, body });
  if (expectedStatus !== undefined) {
    assert.equal(
      status,
      expectedStatus,
      `${method} ${routePath} expected HTTP ${expectedStatus}, got ${status}: ${JSON.stringify(data)}`
    );
  } else {
    assert.ok(
      status >= 200 && status < 300,
      `${method} ${routePath} failed with HTTP ${status}: ${JSON.stringify(data)}`
    );
  }
  return data;
}

async function signInAs(supabaseAuth, email) {
  const { data, error } = await supabaseAuth.auth.signInWithPassword({
    email,
    password: DEMO_PASSWORD,
  });
  if (error || !data.session?.access_token) {
    throw new Error(
      `Sign-in failed for ${email}: ${error?.message ?? 'no session'}. Run node scripts/seed-auth-users.mjs first.`
    );
  }
  const me = await reqOk('GET', '/api/auth/me', {
    token: data.session.access_token,
  });
  assert.equal(me.authenticated, true, `GET /api/auth/me returned false for ${email}`);
  return {
    token: data.session.access_token,
    account: me.account,
    riderProfile: me.rider_profile,
  };
}

async function main() {
  loadEnvLocal();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const serviceKey = process.env.SUPABASE_SECRET_KEY;

  if (!supabaseUrl || !publishableKey || !serviceKey) {
    throw new Error('Missing Supabase env vars in .env.local');
  }

  const supabaseAuth = createClient(supabaseUrl, publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const supabaseAdmin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const tempUserIds = [];

  try {
    console.log(`\nRunning Pulse Authenticated RBAC + E2E flow against ${BASE_URL}\n`);

    // 1. Verify unauthenticated requests are blocked (401)
    console.log('1) Verifying unauthenticated requests return 401...');
    const unauthBootstrap = await reqRaw('GET', '/api/demo/bootstrap');
    assert.equal(unauthBootstrap.status, 401, 'Unauthenticated bootstrap must return 401');

    const unauthImpact = await reqRaw('POST', '/api/incidents/impact', {
      body: { crash_lat: 12.823, crash_lng: 80.0444 },
    });
    assert.equal(unauthImpact.status, 401, 'Unauthenticated impact must return 401');

    const unauthReset = await reqRaw('POST', '/api/demo/reset');
    assert.equal(unauthReset.status, 401, 'Unauthenticated reset must return 401');
    console.log('   OK: 401 enforced across unauthenticated endpoints.');

    // 2. Sign in with all 5 seeded role accounts
    console.log('2) Signing in with seeded Supabase Auth accounts...');
    const rider = await signInAs(supabaseAuth, 'rider@pulse.app');
    const dispatcher = await signInAs(supabaseAuth, 'dispatcher@pulse.app');
    const paramedic = await signInAs(supabaseAuth, 'paramedic@pulse.app');
    const hospital1 = await signInAs(supabaseAuth, 'hospital@pulse.app');
    const hospital2 = await signInAs(supabaseAuth, 'hospital2@pulse.app');

    assert.equal(rider.account.role, 'rider');
    assert.equal(dispatcher.account.role, 'dispatcher');
    assert.equal(paramedic.account.role, 'paramedic');
    assert.equal(hospital1.account.role, 'hospital');
    assert.equal(hospital2.account.role, 'hospital');

    const hospitalTokenMap = new Map();
    if (hospital1.account.hospital_id) {
      hospitalTokenMap.set(hospital1.account.hospital_id, hospital1.token);
    }
    if (hospital2.account.hospital_id) {
      hospitalTokenMap.set(hospital2.account.hospital_id, hospital2.token);
    }
    console.log('   OK: All 5 role sessions verified.');

    async function ensureHospitalToken(hospitalId) {
      if (hospitalTokenMap.has(hospitalId)) {
        return hospitalTokenMap.get(hospitalId);
      }
      const tempEmail = `temp-hosp-${hospitalId.slice(0, 8)}@pulse.app`;
      const { data: created, error: createErr } =
        await supabaseAdmin.auth.admin.createUser({
          email: tempEmail,
          password: DEMO_PASSWORD,
          email_confirm: true,
        });
      if (createErr || !created.user) {
        throw new Error(`Failed temp hospital auth creation: ${createErr?.message}`);
      }
      tempUserIds.push(created.user.id);

      const { error: upsertErr } = await supabaseAdmin.from('user_accounts').upsert({
        user_id: created.user.id,
        email: tempEmail,
        full_name: 'Temp Candidate ER Officer',
        role: 'hospital',
        badge_id: `ER-TMP-${hospitalId.slice(0, 4)}`,
        hospital_id: hospitalId,
      });
      if (upsertErr) {
        throw new Error(`Failed temp user_accounts upsert: ${upsertErr.message}`);
      }

      const signed = await signInAs(supabaseAuth, tempEmail);
      hospitalTokenMap.set(hospitalId, signed.token);
      return signed.token;
    }

    // 3. Reset demo state & verify clean bootstrap
    console.log('3) Resetting demo state & fetching dispatcher bootstrap...');
    await reqOk('POST', '/api/demo/reset', { token: dispatcher.token });
    const boot = await reqOk('GET', '/api/demo/bootstrap', { token: dispatcher.token });
    assert.ok(boot.hospitals.length >= 10, 'Expected at least 10 seeded hospitals');
    const availableAmb = boot.ambulances.find((a) => a.status === 'available');
    assert.ok(availableAmb, 'Expected at least 1 available ambulance after reset');

    // 4. Input validation checks (400 on invalid UUID / coords)
    console.log('4) Verifying malformed UUID & invalid coordinate rejection (400)...');
    const badUuid = await reqRaw('POST', '/api/incidents/not-a-uuid/confirm', {
      token: rider.token,
    });
    assert.equal(badUuid.status, 400, 'Malformed UUID must return 400');

    const badCoords = await reqRaw('POST', '/api/incidents/impact', {
      token: rider.token,
      body: { crash_lat: 999, crash_lng: 80.0444 },
    });
    assert.equal(badCoords.status, 400, 'Out-of-range coordinates must return 400');
    console.log('   OK: Validation returns 400 cleanly.');

    // 5. Rider triggers crash impact (auto-bound to rider profile)
    console.log('5) Rider triggers crash impact -> PRE_ALERT...');
    const impactRes = await reqOk('POST', '/api/incidents/impact', {
      token: rider.token,
      body: {
        crash_lat: 12.823,
        crash_lng: 80.0444,
      },
      expectedStatus: 201,
    });
    const incidentId = impactRes.incident.id;
    assert.equal(impactRes.incident.status, 'PRE_ALERT');
    assert.equal(impactRes.incident.profile_id, rider.account.profile_id);
    console.log(`   Incident ID: ${incidentId} (profile_id auto-bound to rider)`);

    // 6. RBAC 403 checks across mismatched roles
    console.log('6) Verifying RBAC 403 enforcement across roles...');
    const riderAssignAttempt = await reqRaw('POST', `/api/incidents/${incidentId}/assign`, {
      token: rider.token,
      body: { ambulance_id: availableAmb.id },
    });
    assert.equal(riderAssignAttempt.status, 403, 'Rider calling /assign must return 403');

    const riderTriageAttempt = await reqRaw('POST', `/api/incidents/${incidentId}/triage`, {
      token: rider.token,
      body: { hr: 120, sbp: 85, spo2: 88, gcs: 10 },
    });
    assert.equal(riderTriageAttempt.status, 403, 'Rider calling /triage must return 403');

    const dispIdentifyAttempt = await reqRaw('POST', `/api/incidents/${incidentId}/identify`, {
      token: dispatcher.token,
      body: { nfc_uid: 'NFC-CRIT-02', paramedic_id: 'DISP' },
    });
    assert.equal(dispIdentifyAttempt.status, 403, 'Dispatcher calling /identify must return 403');
    console.log('   OK: Unauthorized role transitions blocked with 403.');

    // 7. Rider confirms alert -> DISPATCHED
    console.log('7) Rider confirms alert -> DISPATCHED...');
    const confirmed = await reqOk('POST', `/api/incidents/${incidentId}/confirm`, {
      token: rider.token,
    });
    assert.equal(confirmed.incident.status, 'DISPATCHED');
    assert.match(confirmed.incident.incident_code, /^\d{6}$/);
    console.log(`   Incident code: ${confirmed.incident.incident_code}`);

    // 8. Dispatcher assigns ambulance -> ASSIGNED
    console.log(`8) Dispatcher assigns ${availableAmb.code} -> ASSIGNED...`);
    const assigned = await reqOk('POST', `/api/incidents/${incidentId}/assign`, {
      token: dispatcher.token,
      body: { ambulance_id: availableAmb.id },
    });
    assert.equal(assigned.incident.status, 'ASSIGNED');
    assert.equal(assigned.incident.ambulance_id, availableAmb.id);

    // 9. Paramedic identifies via 6-digit incident_code -> IDENTIFIED
    console.log('9) Paramedic identifies patient via 6-digit code -> IDENTIFIED...');
    const identified = await reqOk('POST', `/api/incidents/${incidentId}/identify`, {
      token: paramedic.token,
      body: {
        incident_code: confirmed.incident.incident_code,
        paramedic_id: paramedic.account.badge_id || 'EMT-TN-402',
      },
    });
    assert.equal(identified.incident.status, 'IDENTIFIED');
    assert.equal(identified.profile.nfc_uid, 'NFC-CRIT-02');
    console.log(
      `   Patient: ${identified.profile.full_name}, Allergies: ${(identified.profile.allergies ?? []).join(', ')}`
    );

    // 10. Paramedic submits critical triage -> ROUTING
    console.log('10) Paramedic submits critical triage -> ROUTING...');
    const triaged = await reqOk('POST', `/api/incidents/${incidentId}/triage`, {
      token: paramedic.token,
      body: {
        vitals: {
          hr: 124,
          sbp: 84,
          spo2: 88,
          gcs: 10,
          heavy_bleeding: true,
          head_injury: false,
        },
      },
    });
    assert.equal(triaged.incident.status, 'ROUTING');
    assert.ok(
      triaged.incident.hospital_candidates.length >= 2,
      'Expected at least 2 candidate hospitals for critical triage'
    );
    const candidate1Id = triaged.incident.hospital_candidates[0];
    const candidate2Id = triaged.incident.hospital_candidates[1];
    console.log(
      `   Routed to Candidate #1: ${triaged.active_hospital.name} (candidates: ${triaged.incident.hospital_candidates.length})`
    );

    const cand1Token = await ensureHospitalToken(candidate1Id);
    const cand2Token = await ensureHospitalToken(candidate2Id);

    // 11. Cross-hospital 403 check: Candidate #2 tries responding while Candidate #1 is active
    console.log('11) Verifying wrong hospital receives 403 on active alert...');
    const wrongHospRes = await reqRaw(
      'POST',
      `/api/incidents/${incidentId}/hospital-response`,
      {
        token: cand2Token,
        body: {
          hospital_id: candidate2Id,
          action: 'accept',
        },
      }
    );
    assert.equal(wrongHospRes.status, 403, 'Non-active hospital response must return 403');
    console.log('   OK: Cross-hospital response blocked with 403.');

    // 12. Candidate #1 rejects -> REROUTED to Candidate #2
    console.log('12) Candidate #1 rejects (ICU Full) -> REROUTED to Candidate #2...');
    const rejected = await reqOk(
      'POST',
      `/api/incidents/${incidentId}/hospital-response`,
      {
        token: cand1Token,
        body: {
          hospital_id: candidate1Id,
          action: 'reject',
          reason: 'ICU Full',
          candidate_index: 0,
        },
      }
    );
    assert.equal(rejected.incident.status, 'REROUTED');
    assert.equal(rejected.incident.candidate_index, 1);
    assert.equal(rejected.incident.active_hospital_id, candidate2Id);
    console.log(`   Rerouted to Candidate #2: ${candidate2Id}`);

    // 13. Candidate #2 accepts -> LOCKED
    console.log('13) Candidate #2 accepts -> LOCKED...');
    const accepted = await reqOk(
      'POST',
      `/api/incidents/${incidentId}/hospital-response`,
      {
        token: cand2Token,
        body: {
          hospital_id: candidate2Id,
          action: 'accept',
          candidate_index: 1,
        },
      }
    );
    assert.equal(accepted.incident.status, 'LOCKED');

    // 14. Clean up via reset
    console.log('14) Cleaning up demo state via POST /api/demo/reset...');
    await reqOk('POST', '/api/demo/reset', { token: dispatcher.token });

    console.log('\nALL RBAC + END-TO-END FLOW CHECKS PASSED.\n');
  } finally {
    for (const userId of tempUserIds) {
      await supabaseAdmin.auth.admin.deleteUser(userId).catch(() => {});
    }
  }
}

main().catch((err) => {
  console.error('\nTEST FAILED:', err);
  process.exit(1);
});
