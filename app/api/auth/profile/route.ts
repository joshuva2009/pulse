import { NextResponse } from 'next/server';
import {
  clampString,
  jsonError,
  parseJsonBody,
  serverError,
} from '@/lib/api-helpers';
import { requireRole } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase/admin';

interface ProfilePatchBody {
  blood_group?: string;
  allergies?: string[] | string;
  contraindicated_meds?: string[] | string;
  emergency_contact?: string;
}

export async function PATCH(request: Request) {
  const guard = await requireRole(['rider'], request);
  if (guard.errorResponse) return guard.errorResponse;

  if (!guard.account.profile_id) {
    return jsonError('No medical profile linked to this rider account', 404);
  }

  const body = await parseJsonBody<ProfilePatchBody>(request);
  if (!body || typeof body !== 'object') {
    return jsonError('Invalid JSON body', 400);
  }

  const updates: Record<string, unknown> = {};

  if (body.blood_group !== undefined) {
    const bg = clampString(body.blood_group, 16);
    if (!bg) return jsonError('blood_group cannot be empty', 400);
    updates.blood_group = bg;
  }

  if (body.emergency_contact !== undefined) {
    const ec = clampString(body.emergency_contact, 160);
    if (!ec) return jsonError('emergency_contact cannot be empty', 400);
    updates.emergency_contact = ec;
  }

  if (body.allergies !== undefined) {
    const arr = Array.isArray(body.allergies)
      ? body.allergies
      : typeof body.allergies === 'string'
        ? body.allergies.split(',')
        : [];
    updates.allergies = arr
      .map((a) => clampString(a, 80))
      .filter((a): a is string => Boolean(a))
      .slice(0, 20);
  }

  if (body.contraindicated_meds !== undefined) {
    const arr = Array.isArray(body.contraindicated_meds)
      ? body.contraindicated_meds
      : typeof body.contraindicated_meds === 'string'
        ? body.contraindicated_meds.split(',')
        : [];
    updates.contraindicated_meds = arr
      .map((m) => clampString(m, 80))
      .filter((m): m is string => Boolean(m))
      .slice(0, 20);
  }

  if (Object.keys(updates).length === 0) {
    return jsonError('At least one profile field is required', 400);
  }

  const { data: profile, error } = await supabaseAdmin
    .from('profiles')
    .update(updates)
    .eq('id', guard.account.profile_id)
    .select()
    .single();

  if (error || !profile) {
    return serverError('auth:profile:patch', error);
  }

  return NextResponse.json({ profile });
}
