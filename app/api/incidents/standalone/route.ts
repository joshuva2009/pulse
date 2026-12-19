import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import {
  clampString,
  isValidCoords,
  jsonError,
  parseJsonBody,
  serverError,
} from '@/lib/api-helpers';
import { requireRole } from '@/lib/auth';
import { reverseGeocode } from '@/lib/geocode';

interface StandaloneBody {
  crash_lat?: number;
  crash_lng?: number;
  crash_address?: string | null;
}

export async function POST(request: Request) {
  const guard = await requireRole(['paramedic'], request);
  if (guard.errorResponse) return guard.errorResponse;

  const body = (await parseJsonBody<StandaloneBody>(request)) ?? {};
  const crashLat = typeof body.crash_lat === 'number' ? body.crash_lat : 12.823;
  const crashLng =
    typeof body.crash_lng === 'number' ? body.crash_lng : 80.0444;

  if (!isValidCoords(crashLat, crashLng)) {
    return jsonError(
      'Valid crash_lat (-90..90) and crash_lng (-180..180) are required',
      400
    );
  }

  let crashAddress = clampString(body.crash_address, 300);
  if (!crashAddress) {
    const resolved = await reverseGeocode(crashLat, crashLng, 2000);
    crashAddress = clampString(resolved.address, 300);
  }

  const { data: incident, error } = await supabaseAdmin
    .from('incidents')
    .insert({
      crash_lat: crashLat,
      crash_lng: crashLng,
      crash_address: crashAddress,
      ambulance_id: guard.account.ambulance_id ?? null,
      created_by_user_id: guard.user.id,
      status: 'PRE_ALERT',
    })
    .select()
    .single();

  if (error) {
    return serverError('incidents:standalone', error);
  }

  return NextResponse.json({ incident }, { status: 201 });
}
