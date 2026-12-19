import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { serverError } from '@/lib/api-helpers';
import { requireRole } from '@/lib/auth';

export async function POST(request: Request) {
  const guard = await requireRole(
    ['dispatcher', 'paramedic', 'hospital', 'rider'],
    request
  );
  if (guard.errorResponse) return guard.errorResponse;

  const nowIso = new Date().toISOString();

  const { error: incError } = await supabaseAdmin
    .from('incidents')
    .update({
      status: 'CLOSED',
      code_expires_at: nowIso,
    })
    .not('status', 'in', '("CLOSED","CANCELLED")');

  if (incError) return serverError('reset:incidents', incError);

  const { error: ambError } = await supabaseAdmin
    .from('ambulances')
    .update({ status: 'available' })
    .neq('status', 'available');

  if (ambError) return serverError('reset:ambulances', ambError);

  const { error: hospError } = await supabaseAdmin
    .from('hospitals')
    .update({
      accepting_trauma: true,
      icu_available: true,
      oxygen_available: true,
      blood_bank_available: true,
    })
    .not('id', 'is', null);

  if (hospError) return serverError('reset:hospitals', hospError);

  return NextResponse.json({
    ok: true,
    reset_at: nowIso,
  });
}
