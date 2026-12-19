import { NextResponse, type NextRequest } from 'next/server';
import { clampString, isValidCoords, jsonError } from '@/lib/api-helpers';
import { requireRole } from '@/lib/auth';
import { reverseGeocode, searchPlaces } from '@/lib/geocode';

export async function GET(request: NextRequest) {
  const guard = await requireRole(
    ['rider', 'paramedic', 'dispatcher', 'hospital'],
    request
  );
  if (guard.errorResponse) return guard.errorResponse;

  const { searchParams } = request.nextUrl;
  const q = searchParams.get('q');
  const latStr = searchParams.get('lat');
  const lngStr = searchParams.get('lng');

  if (q !== null) {
    if (q.trim().length > 200) {
      return jsonError('Query must be 200 characters or fewer', 400);
    }
    const cleanQ = clampString(q, 200);
    if (!cleanQ) {
      return NextResponse.json({ results: [] });
    }
    const results = await searchPlaces(cleanQ);
    return NextResponse.json({ results });
  }

  if (latStr !== null && lngStr !== null) {
    const lat = Number(latStr);
    const lng = Number(lngStr);
    if (!isValidCoords(lat, lng)) {
      return jsonError(
        'Valid numeric lat (-90..90) and lng (-180..180) are required',
        400
      );
    }
    const data = await reverseGeocode(lat, lng);
    return NextResponse.json(data);
  }

  return jsonError('Provide either ?lat=...&lng=... or ?q=...', 400);
}
