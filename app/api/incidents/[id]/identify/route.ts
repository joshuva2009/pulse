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

interface IdentifyBody {
  nfc_uid?: string;
  incident_code?: string;
  paramedic_id?: string;
}

const CODE_REGEX = /^\d{6}$/;

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireRole(['paramedic'], request);
  if (guard.errorResponse) return guard.errorResponse;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return jsonError('Invalid incident ID format', 400);
  }

  const body = await parseJsonBody<IdentifyBody>(request);
  const paramedicId =
    guard.account.badge_id ??
    clampString(body?.paramedic_id, 64) ??
    guard.account.full_name;
  const nfcUid = clampString(body?.nfc_uid, 64);
  const incidentCode = clampString(body?.incident_code, 16);

  if (!nfcUid && !incidentCode) {
    return jsonError('Either nfc_uid or incident_code is required', 400);
  }
  if (incidentCode && !CODE_REGEX.test(incidentCode)) {
    return jsonError('incident_code must be a 6-digit numeric code', 400);
  }

  const { data: incident, error: incError } = await supabaseAdmin
    .from('incidents')
    .select('*')
    .eq('id', id)
    .single();

  if (incError || !incident) {
    return jsonError('Incident not found', 404);
  }

  if (incident.status === 'CLOSED' || incident.status === 'CANCELLED') {
    return jsonError(
      `Incident is ${incident.status} and cannot be accessed`,
      409
    );
  }

  let method: 'nfc' | 'code';
  let profile = null;

  if (nfcUid) {
    method = 'nfc';
    const { data: nfcProfile, error: profError } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('nfc_uid', nfcUid)
      .single();

    if (profError || !nfcProfile) {
      return jsonError('No patient profile found for NFC UID', 404);
    }
    profile = nfcProfile;
  } else {
    method = 'code';
    if (!incident.incident_code || incident.incident_code !== incidentCode) {
      return jsonError('Invalid incident code', 403);
    }
    if (
      !incident.code_expires_at ||
      new Date(incident.code_expires_at).getTime() <= Date.now()
    ) {
      return jsonError('Incident code has expired', 403);
    }
    if (!incident.profile_id) {
      return jsonError(
        'No patient profile linked to this incident; use manual-patient intake',
        404
      );
    }

    const { data: linkedProfile, error: profError } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('id', incident.profile_id)
      .single();

    if (profError || !linkedProfile) {
      return jsonError('Linked patient profile not found', 404);
    }
    profile = linkedProfile;
  }

  const { error: logError } = await supabaseAdmin
    .from('profile_access_logs')
    .insert({
      incident_id: incident.id,
      profile_id: profile.id,
      accessed_by: paramedicId,
      method,
    });

  if (logError) {
    return serverError('incidents:identify:audit', logError);
  }

  const { data: updatedIncident, error: updateError } = await supabaseAdmin
    .from('incidents')
    .update({
      profile_id: profile.id,
      intake_mode: method,
      status: 'IDENTIFIED',
    })
    .eq('id', incident.id)
    .select()
    .single();

  if (updateError) {
    return serverError('incidents:identify:update', updateError);
  }

  return NextResponse.json({
    incident: updatedIncident,
    profile,
  });
}
