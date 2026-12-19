import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import {
  isValidUuid,
  jsonError,
  parseJsonBody,
  serverError,
} from '@/lib/api-helpers';
import { requireRole } from '@/lib/auth';

interface AssignBody {
  ambulance_id?: string;
}

const ASSIGNABLE_STATUSES = new Set(['PRE_ALERT', 'DISPATCHED', 'ASSIGNED']);

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireRole(['dispatcher'], request);
  if (guard.errorResponse) return guard.errorResponse;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return jsonError('Invalid incident ID format', 400);
  }

  const body = await parseJsonBody<AssignBody>(request);
  if (!body || !isValidUuid(body.ambulance_id)) {
    return jsonError('Valid ambulance_id UUID is required', 400);
  }

  const { data: existingInc, error: incFetchErr } = await supabaseAdmin
    .from('incidents')
    .select('id, status')
    .eq('id', id)
    .single();

  if (incFetchErr || !existingInc) {
    return jsonError('Incident not found', 404);
  }

  if (!ASSIGNABLE_STATUSES.has(existingInc.status)) {
    return jsonError(
      `Cannot assign ambulance to incident in status ${existingInc.status}`,
      409
    );
  }

  const { data: ambulance, error: ambError } = await supabaseAdmin
    .from('ambulances')
    .select('id, code, status')
    .eq('id', body.ambulance_id)
    .single();

  if (ambError || !ambulance) {
    return jsonError('Ambulance not found', 404);
  }

  if (ambulance.status === 'busy') {
    return jsonError('Ambulance is already busy on another incident', 409);
  }

  const { data: claimedAmb, error: claimErr } = await supabaseAdmin
    .from('ambulances')
    .update({ status: 'busy' })
    .eq('id', body.ambulance_id)
    .eq('status', 'available')
    .select('id, code, status')
    .single();

  if (claimErr || !claimedAmb) {
    return jsonError('Ambulance is no longer available', 409);
  }

  const { data: incident, error } = await supabaseAdmin
    .from('incidents')
    .update({
      ambulance_id: body.ambulance_id,
      status: 'ASSIGNED',
    })
    .eq('id', id)
    .select()
    .single();

  if (error || !incident) {
    await supabaseAdmin
      .from('ambulances')
      .update({ status: 'available' })
      .eq('id', body.ambulance_id);
    if (error) return serverError('incidents:assign', error);
    return jsonError('Incident not found', 404);
  }

  return NextResponse.json({ incident, ambulance: claimedAmb });
}
