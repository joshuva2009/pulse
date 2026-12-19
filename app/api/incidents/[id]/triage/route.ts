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
import { QUICK_SYMPTOM_OPTIONS } from '@/lib/symptom-detector';
import {
  evaluateTriage,
  findNearestGovtTrauma,
  matchHospitalCandidatesByRoad,
} from '@/lib/triage';
import type { Hospital, VitalsInput } from '@/lib/types';

interface TriageBody extends Partial<VitalsInput> {
  vitals?: VitalsInput;
}

const VALID_SYMPTOM_IDS = new Set(QUICK_SYMPTOM_OPTIONS.map((o) => o.id));

function isFiniteInRange(val: unknown, min: number, max: number): val is number {
  return (
    typeof val === 'number' &&
    Number.isFinite(val) &&
    val >= min &&
    val <= max
  );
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

  const body = await parseJsonBody<TriageBody>(request);
  const rawVitals: Partial<VitalsInput> | undefined =
    body?.vitals ?? (body ?? undefined);

  if (
    !rawVitals ||
    !isFiniteInRange(rawVitals.hr, 0, 300) ||
    !isFiniteInRange(rawVitals.sbp, 0, 350) ||
    !isFiniteInRange(rawVitals.spo2, 0, 100) ||
    !isFiniteInRange(rawVitals.gcs, 3, 15)
  ) {
    return jsonError(
      'vitals with valid numeric ranges required: hr (0..300), sbp (0..350), spo2 (0..100), gcs (3..15)',
      400
    );
  }

  const symptomsText = clampString(rawVitals.symptoms_text, 1000) ?? undefined;
  const rawSelected = Array.isArray(rawVitals.selected_symptoms)
    ? rawVitals.selected_symptoms
    : [];
  const selectedSymptoms = rawSelected.filter(
    (s): s is string => typeof s === 'string' && VALID_SYMPTOM_IDS.has(s)
  );

  const vitals: VitalsInput = {
    hr: rawVitals.hr,
    sbp: rawVitals.sbp,
    spo2: rawVitals.spo2,
    gcs: rawVitals.gcs,
    heavy_bleeding: Boolean(rawVitals.heavy_bleeding),
    head_injury: Boolean(rawVitals.head_injury),
    symptoms_text: symptomsText,
    selected_symptoms: selectedSymptoms.length > 0 ? selectedSymptoms : undefined,
  };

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
      `Cannot triage incident in status ${incident.status}`,
      409
    );
  }

  const { data: hospitals, error: hospError } = await supabaseAdmin
    .from('hospitals')
    .select('*');

  if (hospError || !hospitals) {
    return serverError('incidents:triage:hospitals', hospError);
  }

  const triage = evaluateTriage(vitals);
  const rankedCandidates = await matchHospitalCandidatesByRoad(
    hospitals as Hospital[],
    triage.required_capabilities,
    incident.crash_lat,
    incident.crash_lng,
    4
  );

  const candidateIds = rankedCandidates.map((c) => c.hospital.id);
  const vitalsPayload = {
    ...vitals,
    shock_index: triage.shock_index,
    severity: triage.severity,
    detected_cues: triage.detected_cues,
    detected_reasons: triage.reasons,
  };

  if (candidateIds.length > 0) {
    const { data: updated, error: updateError } = await supabaseAdmin
      .from('incidents')
      .update({
        vitals: vitalsPayload,
        required_capabilities: triage.required_capabilities,
        hospital_candidates: candidateIds,
        candidate_index: 0,
        active_hospital_id: candidateIds[0],
        status: 'ROUTING',
        reject_reason: null,
      })
      .eq('id', id)
      .select()
      .single();

    if (updateError) {
      return serverError('incidents:triage:update', updateError);
    }

    return NextResponse.json({
      incident: updated,
      triage,
      candidates: rankedCandidates,
      active_hospital: rankedCandidates[0].hospital,
    });
  }

  const fallbackHospital = findNearestGovtTrauma(
    hospitals as Hospital[],
    incident.crash_lat,
    incident.crash_lng
  );

  if (!fallbackHospital) {
    return jsonError(
      'No matching hospitals and no government trauma center available',
      500
    );
  }

  const { data: updated, error: updateError } = await supabaseAdmin
    .from('incidents')
    .update({
      vitals: vitalsPayload,
      required_capabilities: triage.required_capabilities,
      hospital_candidates: [],
      candidate_index: 0,
      active_hospital_id: fallbackHospital.id,
      status: 'FALLBACK_TRAUMA',
      reject_reason: null,
    })
    .eq('id', id)
    .select()
    .single();

  if (updateError) {
    return serverError('incidents:triage:fallback', updateError);
  }

  return NextResponse.json({
    incident: updated,
    triage,
    candidates: [],
    active_hospital: fallbackHospital,
  });
}
