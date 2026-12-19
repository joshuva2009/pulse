import { NextResponse } from 'next/server';
import { isValidCoords, jsonError, parseJsonBody } from '@/lib/api-helpers';
import { requireRole } from '@/lib/auth';
import { computeRoadRoute } from '@/lib/routing';

interface RouteBody {
  fromLat?: number;
  fromLng?: number;
  toLat?: number;
  toLng?: number;
}

export async function POST(request: Request) {
  const guard = await requireRole(
    ['rider', 'paramedic', 'dispatcher', 'hospital'],
    request
  );
  if (guard.errorResponse) return guard.errorResponse;

  const body = await parseJsonBody<RouteBody>(request);
  if (
    !body ||
    !isValidCoords(body.fromLat, body.fromLng) ||
    !isValidCoords(body.toLat, body.toLng)
  ) {
    return jsonError(
      'Valid numeric coordinates fromLat/fromLng (-90..90, -180..180) and toLat/toLng are required',
      400
    );
  }

  const route = await computeRoadRoute(
    body.fromLat!,
    body.fromLng!,
    body.toLat!,
    body.toLng!
  );
  return NextResponse.json(route);
}
