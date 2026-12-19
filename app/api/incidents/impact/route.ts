import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import {
  clampString,
  isValidCoords,
  isValidUuid,
  jsonError,
  parseJsonBody,
  serverError,
} from '@/lib/api-helpers';
import { requireRole } from '@/lib/auth';
import { reverseGeocode } from '@/lib/geocode';

interface ImpactBody {
  crash_lat?: number;
  crash_lng?: number;
  crash_address?: string | null;
  profile_id?: string | null;
}

export async function POST(request: Request) {
  const guard = await requireRole(['rider', 'dispatcher'], request);
  if (guard.errorResponse) return guard.errorResponse;

  const body = await parseJsonBody<ImpactBody>(request);
  if (!body || !isValidCoords(body.crash_lat, body.crash_lng)) {
    return jsonError(
      'Valid crash_lat (-90..90) and crash_lng (-180..180) are required',
      400
    );
  }

  let profileId: string | null = null;
  if (guard.account.role === 'rider') {
    profileId = guard.account.profile_id ?? null;
  } else if (body.profile_id !== undefined && body.profile_id !== null) {
    if (!isValidUuid(body.profile_id)) {
      return jsonError('Invalid profile_id UUID format', 400);
    }
    profileId = body.profile_id;
  }

  let crashAddress = clampString(body.crash_address, 300);
  if (!crashAddress) {
    const resolved = await reverseGeocode(
      body.crash_lat!,
      body.crash_lng!,
      2000
    );
    crashAddress = clampString(resolved.address, 300);
  }

  const { data: incident, error } = await supabaseAdmin
    .from('incidents')
    .insert({
      crash_lat: body.crash_lat,
      crash_lng: body.crash_lng,
      crash_address: crashAddress,
      profile_id: profileId,
      created_by_user_id: guard.user.id,
      status: 'PRE_ALERT',
    })
    .select()
    .single();

  if (error) {
    return serverError('incidents:impact', error);
  }

  return NextResponse.json({ incident }, { status: 201 });
}
