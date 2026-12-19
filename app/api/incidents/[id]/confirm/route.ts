import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import {
  generateSixDigitCode,
  isValidUuid,
  jsonError,
  serverError,
} from '@/lib/api-helpers';
import { requireRole } from '@/lib/auth';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireRole(['rider', 'dispatcher'], request);
  if (guard.errorResponse) return guard.errorResponse;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return jsonError('Invalid incident ID format', 400);
  }

  const { data: existing, error: fetchError } = await supabaseAdmin
    .from('incidents')
    .select('id, status, profile_id, created_by_user_id')
    .eq('id', id)
    .single();

  if (fetchError || !existing) {
    return jsonError('Incident not found', 404);
  }

  if (guard.account.role === 'rider') {
    const ownsByUser = existing.created_by_user_id === guard.user.id;
    const ownsByProfile =
      Boolean(guard.account.profile_id) &&
      existing.profile_id === guard.account.profile_id;
    if (!ownsByUser && !ownsByProfile) {
      return jsonError('You can only confirm your own incident', 403);
    }
  }

  if (existing.status !== 'PRE_ALERT') {
    return jsonError(
      `Cannot confirm incident in status ${existing.status}`,
      409
    );
  }

  const codeExpiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();

  for (let attempt = 0; attempt < 5; attempt++) {
    const incidentCode = generateSixDigitCode();
    const { data: incident, error } = await supabaseAdmin
      .from('incidents')
      .update({
        incident_code: incidentCode,
        code_expires_at: codeExpiresAt,
        status: 'DISPATCHED',
      })
      .eq('id', id)
      .eq('status', 'PRE_ALERT')
      .select()
      .single();

    if (!error && incident) {
      return NextResponse.json({ incident });
    }

    if (error && !error.message.toLowerCase().includes('unique')) {
      return serverError('incidents:confirm', error);
    }
  }

  return jsonError('Failed to generate unique incident code', 500);
}
