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
import type { ManualPatientInput } from '@/lib/types';

interface ManualPatientBody {
  manual_patient?: ManualPatientInput;
  full_name?: string;
  blood_group?: string;
  allergies?: string[];
  estimated_age?: number;
  sex?: string;
  apparent_injuries?: string;
  notes?: string;
}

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

  const body = await parseJsonBody<ManualPatientBody>(request);
  if (!body || typeof body !== 'object') {
    return jsonError('Invalid JSON body', 400);
  }

  const { data: existing, error: fetchErr } = await supabaseAdmin
    .from('incidents')
    .select('id, status')
    .eq('id', id)
    .single();

  if (fetchErr || !existing) {
    return jsonError('Incident not found', 404);
  }

  if (existing.status === 'CLOSED' || existing.status === 'CANCELLED') {
    return jsonError(
      `Cannot update patient on incident in status ${existing.status}`,
      409
    );
  }

  const raw = body.manual_patient ?? body;
  const rawAllergies = Array.isArray(raw.allergies) ? raw.allergies : [];
  const allergies = rawAllergies
    .map((a) => clampString(a, 80))
    .filter((a): a is string => Boolean(a))
    .slice(0, 20);

  const estimatedAge =
    typeof raw.estimated_age === 'number' &&
    Number.isFinite(raw.estimated_age) &&
    raw.estimated_age >= 0 &&
    raw.estimated_age <= 130
      ? Math.round(raw.estimated_age)
      : undefined;

  const manualPatient: ManualPatientInput = {
    full_name: clampString(raw.full_name, 120) ?? 'Unidentified Trauma Patient',
    blood_group: clampString(raw.blood_group, 16) ?? 'Unknown',
    allergies,
    estimated_age: estimatedAge,
    sex: clampString(raw.sex, 32) ?? undefined,
    apparent_injuries: clampString(raw.apparent_injuries, 300) ?? undefined,
    notes: clampString(raw.notes, 500) ?? undefined,
  };

  const { data: incident, error } = await supabaseAdmin
    .from('incidents')
    .update({
      manual_patient: manualPatient,
      intake_mode: 'manual',
      status: 'IDENTIFIED',
    })
    .eq('id', id)
    .select()
    .single();

  if (error || !incident) {
    if (error) return serverError('incidents:manual-patient', error);
    return jsonError('Incident not found', 404);
  }

  return NextResponse.json({ incident });
}
