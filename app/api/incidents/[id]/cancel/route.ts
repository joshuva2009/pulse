import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { isValidUuid, jsonError, serverError } from '@/lib/api-helpers';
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
    .select('id, status, ambulance_id, profile_id, created_by_user_id')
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
      return jsonError('You can only cancel your own incident', 403);
    }
  }

  if (existing.status === 'CANCELLED' || existing.status === 'CLOSED') {
    return jsonError(
      `Cannot cancel incident in status ${existing.status}`,
      409
    );
  }

  const { data: incident, error } = await supabaseAdmin
    .from('incidents')
    .update({ status: 'CANCELLED' })
    .eq('id', id)
    .select()
    .single();

  if (error) {
    return serverError('incidents:cancel', error);
  }

  if (existing.ambulance_id) {
    await supabaseAdmin
      .from('ambulances')
      .update({ status: 'available' })
      .eq('id', existing.ambulance_id);
  }

  return NextResponse.json({ incident });
}
