import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  clampString,
  isValidUuid,
  jsonError,
  parseJsonBody,
  sanitizeTel,
  serverError,
} from '@/lib/api-helpers';
import { supabaseAdmin } from '@/lib/supabase/admin';
import type { UserRole } from '@/lib/types';

interface RegisterBody {
  email?: string;
  password?: string;
  full_name?: string;
  role?: UserRole;
  badge_id?: string;
  ambulance_id?: string;
  hospital_id?: string;
  blood_group?: string;
  allergies?: string[] | string;
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
  dob?: string;
}

const VALID_ROLES = new Set<UserRole>([
  'rider',
  'paramedic',
  'dispatcher',
  'hospital',
]);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: Request) {
  const body = await parseJsonBody<RegisterBody>(request);
  if (!body || typeof body !== 'object') {
    return jsonError('Invalid JSON body', 400);
  }

  const email = clampString(body.email, 160)?.toLowerCase() ?? null;
  const password = typeof body.password === 'string' ? body.password : '';
  const fullName = clampString(body.full_name, 120);
  const role = body.role;

  if (!email || !EMAIL_REGEX.test(email)) {
    return jsonError('A valid email address is required', 400);
  }
  if (password.length < 8 || password.length > 128) {
    return jsonError('Password must be between 8 and 128 characters', 400);
  }
  if (!fullName) {
    return jsonError('full_name is required (max 120 chars)', 400);
  }
  if (!role || !VALID_ROLES.has(role)) {
    return jsonError(
      'role must be one of: rider, paramedic, dispatcher, hospital',
      400
    );
  }

  let badgeId: string | null = null;
  let ambulanceId: string | null = null;
  let hospitalId: string | null = null;

  // Validate role-specific fields before creating any auth user
  let bloodGroup: string | null = null;
  let allergies: string[] = [];
  let emergencyContact = '';
  let dob = '1995-01-01';

  if (role === 'rider') {
    bloodGroup = clampString(body.blood_group, 16);
    const ecName = clampString(body.emergency_contact_name, 100);
    const ecPhone = sanitizeTel(
      clampString(body.emergency_contact_phone, 32)
    );
    if (!bloodGroup) {
      return jsonError('blood_group is required for rider accounts', 400);
    }
    if (!ecName || !ecPhone) {
      return jsonError(
        'emergency_contact_name and emergency_contact_phone are required for rider accounts',
        400
      );
    }
    emergencyContact = `${ecName} (${ecPhone})`;

    const rawAllergies = Array.isArray(body.allergies)
      ? body.allergies
      : typeof body.allergies === 'string'
        ? body.allergies.split(',')
        : [];
    allergies = rawAllergies
      .map((a) => clampString(a, 80))
      .filter((a): a is string => Boolean(a))
      .slice(0, 20);

    if (typeof body.dob === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dob)) {
      dob = body.dob;
    }
  } else {
    badgeId = clampString(body.badge_id, 64);
    if (!badgeId) {
      return jsonError(`badge_id is required for ${role} accounts`, 400);
    }

    if (role === 'paramedic' && body.ambulance_id) {
      if (!isValidUuid(body.ambulance_id)) {
        return jsonError('Invalid ambulance_id UUID format', 400);
      }
      const { data: amb, error: ambErr } = await supabaseAdmin
        .from('ambulances')
        .select('id')
        .eq('id', body.ambulance_id)
        .single();
      if (ambErr || !amb) {
        return jsonError('Selected ambulance not found', 400);
      }
      ambulanceId = amb.id;
    }

    if (role === 'hospital') {
      if (!isValidUuid(body.hospital_id)) {
        return jsonError('Valid hospital_id UUID is required for hospital role', 400);
      }
      const { data: hosp, error: hospErr } = await supabaseAdmin
        .from('hospitals')
        .select('id')
        .eq('id', body.hospital_id)
        .single();
      if (hospErr || !hosp) {
        return jsonError('Selected hospital not found', 400);
      }
      hospitalId = hosp.id;
    }
  }

  // Create Supabase Auth user
  const { data: createdAuth, error: authErr } =
    await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });

  if (authErr || !createdAuth.user) {
    const msg = authErr?.message?.toLowerCase() ?? '';
    if (msg.includes('already') || msg.includes('registered') || msg.includes('exists')) {
      return jsonError('An account with this email already exists', 409);
    }
    return serverError('auth:register:createUser', authErr);
  }

  const userId = createdAuth.user.id;
  let profileId: string | null = null;

  try {
    let nfcUid: string | null = null;
    if (role === 'rider') {
      const hex = crypto.randomBytes(3).toString('hex').toUpperCase();
      nfcUid = `NFC-USR-${hex}`;
      badgeId = `RDR-${hex}`;
      const { data: prof, error: profErr } = await supabaseAdmin
        .from('profiles')
        .insert({
          full_name: fullName,
          dob,
          blood_group: bloodGroup,
          allergies,
          contraindicated_meds: [],
          emergency_contact: emergencyContact,
          nfc_uid: nfcUid,
        })
        .select('id')
        .single();

      if (profErr || !prof) {
        throw profErr ?? new Error('Failed to create rider profile');
      }
      profileId = prof.id;
    }

    const { data: account, error: accErr } = await supabaseAdmin
      .from('user_accounts')
      .insert({
        user_id: userId,
        email,
        full_name: fullName,
        role,
        badge_id: badgeId,
        profile_id: profileId,
        ambulance_id: ambulanceId,
        hospital_id: hospitalId,
      })
      .select()
      .single();

    if (accErr || !account) {
      throw accErr ?? new Error('Failed to create user_accounts row');
    }

    return NextResponse.json(
      { account, login_id: badgeId, nfc_uid: nfcUid },
      { status: 201 }
    );
  } catch (err) {
    // Roll back created profile & auth user on partial failure
    if (profileId) {
      await supabaseAdmin.from('profiles').delete().eq('id', profileId);
    }
    await supabaseAdmin.auth.admin.deleteUser(userId);
    return serverError('auth:register:db', err);
  }
}
