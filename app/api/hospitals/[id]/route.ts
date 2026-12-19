import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import {
  isValidUuid,
  jsonError,
  parseJsonBody,
  serverError,
} from '@/lib/api-helpers';
import { requireRole } from '@/lib/auth';

const ALLOWED_TOGGLES = new Set([
  'accepting_trauma',
  'icu_available',
  'oxygen_available',
  'blood_bank_available',
]);

interface HospitalPatchBody {
  accepting_trauma?: boolean;
  icu_available?: boolean;
  oxygen_available?: boolean;
  blood_bank_available?: boolean;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireRole(['hospital'], request);
  if (guard.errorResponse) return guard.errorResponse;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return jsonError('Invalid hospital ID format', 400);
  }

  if (guard.account.hospital_id !== id) {
    return jsonError(
      'You are not authorized to modify another hospital facility',
      403
    );
  }

  const body = await parseJsonBody<Record<string, unknown>>(request);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonError('Invalid JSON body', 400);
  }

  for (const key of Object.keys(body)) {
    if (!ALLOWED_TOGGLES.has(key)) {
      return jsonError(`Unsupported field: ${key}`, 400);
    }
  }

  const updates: HospitalPatchBody = {};
  if (typeof body.accepting_trauma === 'boolean') {
    updates.accepting_trauma = body.accepting_trauma;
  }
  if (typeof body.icu_available === 'boolean') {
    updates.icu_available = body.icu_available;
  }
  if (typeof body.oxygen_available === 'boolean') {
    updates.oxygen_available = body.oxygen_available;
  }
  if (typeof body.blood_bank_available === 'boolean') {
    updates.blood_bank_available = body.blood_bank_available;
  }

  if (Object.keys(updates).length === 0) {
    return jsonError('At least one boolean availability field is required', 400);
  }

  const { data: hospital, error } = await supabaseAdmin
    .from('hospitals')
    .update(updates)
    .eq('id', id)
    .select()
    .single();

  if (error) {
    if (error.code === 'PGRST116') {
      return jsonError('Hospital not found', 404);
    }
    return serverError('hospitals:patch', error);
  }
  if (!hospital) {
    return jsonError('Hospital not found', 404);
  }

  return NextResponse.json({ hospital });
}
