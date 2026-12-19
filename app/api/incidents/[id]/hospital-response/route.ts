import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import {
  clampString,
  isValidUuid,
  jsonError,
  parseJsonBody,
  serverError,
} from '@/lib/api-helpers';
import { requireRole } from '@/lib/auth';
import { findNearestGovtTrauma } from '@/lib/triage';
import type { Hospital } from '@/lib/types';

interface HospitalResponseBody {
  hospital_id?: string;
  action?: 'accept' | 'reject' | 'timeout';
  reason?: string;
  candidate_index?: number;
}

const RESPONDABLE_STATUSES = new Set([
  'ROUTING',
  'REROUTED',
  'FALLBACK_TRAUMA',
]);

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireRole(['hospital'], request);
  if (guard.errorResponse) return guard.errorResponse;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return jsonError('Invalid incident ID format', 400);
  }

  const body = await parseJsonBody<HospitalResponseBody>(request);

  if (
    !body ||
    !isValidUuid(body.hospital_id) ||
    !body.action ||
    !['accept', 'reject', 'timeout'].includes(body.action)
  ) {
    return jsonError(
      'Valid hospital_id UUID and action (accept | reject | timeout) are required',
      400
    );
  }

  if (guard.account.hospital_id !== body.hospital_id) {
    return jsonError(
      'You are not authorized to respond for this hospital',
      403
    );
  }

  const { data: incident, error: incError } = await supabaseAdmin
    .from('incidents')
    .select('*')
    .eq('id', id)
    .single();

  if (incError || !incident) {
    return jsonError('Incident not found', 404);
  }

  if (incident.active_hospital_id !== guard.account.hospital_id) {
    return jsonError(
      'This incident is not currently assigned to your hospital',
      403
    );
  }

  if (!RESPONDABLE_STATUSES.has(incident.status)) {
    return jsonError(
      `Incident in status ${incident.status} cannot accept hospital responses`,
      409
    );
  }

  if (
    typeof body.candidate_index === 'number' &&
    body.candidate_index !== incident.candidate_index
  ) {
    return jsonError(
      'Stale candidate_index; incident was already rerouted',
      409
    );
  }

  if (body.action === 'accept') {
    const { data: updated, error } = await supabaseAdmin
      .from('incidents')
      .update({
        status: 'LOCKED',
        reject_reason: null,
      })
      .eq('id', id)
      .eq('active_hospital_id', body.hospital_id)
      .eq('candidate_index', incident.candidate_index)
      .select()
      .single();

    if (error || !updated) {
      if (error && error.code !== 'PGRST116') {
        return serverError('incidents:hospital-response:accept', error);
      }
      return jsonError('Incident state changed concurrently; refresh and retry', 409);
    }

    return NextResponse.json({ incident: updated });
  }

  const nextIndex = (incident.candidate_index ?? 0) + 1;
  const candidates: string[] = incident.hospital_candidates ?? [];
  const rejectReason =
    clampString(body.reason, 300) ??
    (body.action === 'timeout'
      ? 'Response timeout'
      : 'Rejected by hospital');

  if (nextIndex < candidates.length) {
    const nextHospitalId = candidates[nextIndex];
    const { data: updated, error } = await supabaseAdmin
      .from('incidents')
      .update({
        candidate_index: nextIndex,
        active_hospital_id: nextHospitalId,
        status: 'REROUTED',
        reject_reason: rejectReason,
      })
      .eq('id', id)
      .eq('active_hospital_id', body.hospital_id)
      .eq('candidate_index', incident.candidate_index)
      .select()
      .single();

    if (error || !updated) {
      if (error && error.code !== 'PGRST116') {
        return serverError('incidents:hospital-response:reroute', error);
      }
      return jsonError('Incident state changed concurrently; refresh and retry', 409);
    }

    return NextResponse.json({ incident: updated });
  }

  const { data: hospitals, error: hospError } = await supabaseAdmin
    .from('hospitals')
    .select('*');

  if (hospError || !hospitals) {
    return serverError('incidents:hospital-response:hospitals', hospError);
  }

  const fallbackHospital = findNearestGovtTrauma(
    hospitals as Hospital[],
    incident.crash_lat,
    incident.crash_lng
  );

  if (!fallbackHospital) {
    return jsonError(
      'No government trauma center available for fallback',
      500
    );
  }

  const { data: updated, error } = await supabaseAdmin
    .from('incidents')
    .update({
      candidate_index: nextIndex,
      active_hospital_id: fallbackHospital.id,
      status: 'FALLBACK_TRAUMA',
      reject_reason: rejectReason,
    })
    .eq('id', id)
    .eq('active_hospital_id', body.hospital_id)
    .eq('candidate_index', incident.candidate_index)
    .select()
    .single();

  if (error || !updated) {
    if (error && error.code !== 'PGRST116') {
      return serverError('incidents:hospital-response:fallback', error);
    }
    return jsonError('Incident state changed concurrently; refresh and retry', 409);
  }

  return NextResponse.json({
    incident: updated,
    fallback_hospital: fallbackHospital,
  });
}
