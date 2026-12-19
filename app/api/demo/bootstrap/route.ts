import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { serverError } from '@/lib/api-helpers';
import { requireRole } from '@/lib/auth';
import type { IncidentStatus, PatientSummary } from '@/lib/types';

const PARAMEDIC_SUMMARY_STATUSES = new Set<IncidentStatus>([
  'IDENTIFIED',
  'ROUTING',
  'REROUTED',
  'LOCKED',
  'FALLBACK_TRAUMA',
]);

const HOSPITAL_SUMMARY_STATUSES = new Set<IncidentStatus>([
  'ROUTING',
  'REROUTED',
  'LOCKED',
  'FALLBACK_TRAUMA',
]);

export async function GET(request: Request) {
  const guard = await requireRole(
    ['rider', 'paramedic', 'dispatcher', 'hospital'],
    request
  );
  if (guard.errorResponse) return guard.errorResponse;

  const { account, user } = guard;

  const [hospitalsRes, ambulancesRes, incidentsRes, profilesRes] =
    await Promise.all([
      supabaseAdmin.from('hospitals').select('*').order('name'),
      supabaseAdmin.from('ambulances').select('*').order('code'),
      supabaseAdmin
        .from('incidents')
        .select('*')
        .not('status', 'in', '("CLOSED","CANCELLED")')
        .order('created_at', { ascending: false }),
      supabaseAdmin
        .from('profiles')
        .select('id, full_name, nfc_uid')
        .order('full_name'),
    ]);

  if (hospitalsRes.error) return serverError('bootstrap:hospitals', hospitalsRes.error);
  if (ambulancesRes.error) return serverError('bootstrap:ambulances', ambulancesRes.error);
  if (incidentsRes.error) return serverError('bootstrap:incidents', incidentsRes.error);
  if (profilesRes.error) return serverError('bootstrap:profiles', profilesRes.error);

  let incidents = incidentsRes.data ?? [];

  // Scope incidents for riders strictly to their own cases
  if (account.role === 'rider') {
    incidents = incidents.filter(
      (inc) =>
        inc.created_by_user_id === user.id ||
        (Boolean(account.profile_id) && inc.profile_id === account.profile_id)
    );
  }

  // Scope patient_summary strictly by role and status
  // Dispatcher never receives patient_summary; hospital only receives it for active alerts to their facility
  const shouldIncludeSummary = (inc: (typeof incidents)[number]): boolean => {
    if (!inc.profile_id) return false;
    const status = inc.status as IncidentStatus;
    if (account.role === 'paramedic') {
      return PARAMEDIC_SUMMARY_STATUSES.has(status);
    }
    if (account.role === 'hospital') {
      return (
        HOSPITAL_SUMMARY_STATUSES.has(status) &&
        inc.active_hospital_id === account.hospital_id
      );
    }
    return false;
  };

  const profileIdsToFetch = Array.from(
    new Set(
      incidents
        .filter(shouldIncludeSummary)
        .map((inc) => inc.profile_id as string)
    )
  );

  const summaryMap = new Map<string, PatientSummary>();

  if (profileIdsToFetch.length > 0) {
    const { data: fullProfiles, error: summaryError } = await supabaseAdmin
      .from('profiles')
      .select(
        'id, full_name, blood_group, allergies, contraindicated_meds, emergency_contact'
      )
      .in('id', profileIdsToFetch);

    if (summaryError) {
      return serverError('bootstrap:patient_summary', summaryError);
    }

    for (const p of fullProfiles ?? []) {
      summaryMap.set(p.id, {
        full_name: p.full_name,
        blood_group: p.blood_group,
        allergies: p.allergies ?? [],
        contraindicated_meds: p.contraindicated_meds ?? [],
        emergency_contact: p.emergency_contact,
      });
    }
  }

  const enrichedIncidents = incidents.map((inc) => ({
    ...inc,
    patient_summary: shouldIncludeSummary(inc)
      ? (summaryMap.get(inc.profile_id as string) ?? null)
      : null,
  }));

  let riderProfile = null;
  if (account.role === 'rider' && account.profile_id) {
    const { data } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('id', account.profile_id)
      .single();
    riderProfile = data ?? null;
  }

  const demoRiders = (profilesRes.data ?? []).map((p) => ({
    id: p.id,
    full_name: p.full_name,
    nfc_uid: p.nfc_uid,
  }));

  return NextResponse.json({
    account,
    rider_profile: riderProfile,
    hospitals: hospitalsRes.data,
    ambulances: ambulancesRes.data,
    active_incidents: enrichedIncidents,
    demo_profiles: demoRiders,
    demo_riders: demoRiders,
  });
}
