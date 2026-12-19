import type { Hospital, TriageSeverity, VitalsInput } from './types';
import { computeRoadRoute } from './routing';
import { analyzeSymptoms } from './symptom-detector';

export interface TriageEvaluation {
  severity: TriageSeverity;
  shock_index: number | null;
  required_capabilities: string[];
  reasons: string[];
  detected_cues: string[];
}

export interface RankedHospital {
  hospital: Hospital;
  distance_km: number;
  eta_minutes: number;
}

const EARTH_RADIUS_KM = 6371;

/**
 * Computes great-circle distance in kilometers between two lat/lng coordinates.
 */
export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
    Math.cos(toRad(lat2)) *
    Math.sin(dLng / 2) *
    Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/**
 * Optional OSRM driving ETA helper with a strict timeout.
 * Falls back cleanly to Haversine-based estimate (~40 km/h urban/highway mix) if OSRM times out or fails.
 */
export async function estimateEtaMinutes(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
  timeoutMs = 1500
): Promise<{ eta_minutes: number; distance_km: number; source: 'osrm' | 'haversine' }> {
  const haversineKm = haversineDistanceKm(fromLat, fromLng, toLat, toLng);
  const fallbackEta = Math.max(1, Math.round((haversineKm / 40) * 60));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=false`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      return { eta_minutes: fallbackEta, distance_km: haversineKm, source: 'haversine' };
    }
    const data = (await res.json()) as {
      routes?: Array<{ duration: number; distance: number }>;
    };
    const route = data.routes?.[0];
    if (!route) {
      return { eta_minutes: fallbackEta, distance_km: haversineKm, source: 'haversine' };
    }
    return {
      eta_minutes: Math.max(1, Math.round(route.duration / 60)),
      distance_km: Number((route.distance / 1000).toFixed(2)),
      source: 'osrm',
    };
  } catch {
    return { eta_minutes: fallbackEta, distance_km: haversineKm, source: 'haversine' };
  } finally {
    clearTimeout(timer);
  }
}

const SEVERITY_ORDER: Record<TriageSeverity, number> = {
  STABLE: 1,
  MODERATE: 2,
  CRITICAL: 3,
};

function escalateSeverity(
  a: TriageSeverity,
  b: TriageSeverity | null
): TriageSeverity {
  if (!b) return a;
  return SEVERITY_ORDER[b] > SEVERITY_ORDER[a] ? b : a;
}

/**
 * Transparent, rule-based decision-support triage (NOT AI diagnosis).
 * Combines vitals (Shock Index = HR / SBP, GCS, SpO2) with deterministic
 * symptom/keyword cues using safety-first escalation.
 */
export function evaluateTriage(vitals: VitalsInput): TriageEvaluation {
  const {
    hr,
    sbp,
    spo2,
    gcs,
    symptoms_text = '',
    selected_symptoms = [],
  } = vitals;

  const symptomAnalysis = analyzeSymptoms(symptoms_text, selected_symptoms);
  const heavy_bleeding = Boolean(
    vitals.heavy_bleeding || symptomAnalysis.inferred_flags.heavy_bleeding
  );
  const head_injury = Boolean(
    vitals.head_injury || symptomAnalysis.inferred_flags.head_injury
  );

  const shock_index = sbp > 0 ? Number((hr / sbp).toFixed(2)) : null;
  const reasons: string[] = [];

  const isVitalsCritical =
    sbp <= 0 ||
    (shock_index !== null && shock_index > 0.9) ||
    gcs <= 12 ||
    spo2 < 92 ||
    heavy_bleeding === true;

  let vitalsSeverity: TriageSeverity = 'STABLE';
  let vitalsCaps: string[] = ['basic_er'];

  if (isVitalsCritical) {
    vitalsSeverity = 'CRITICAL';
    if (sbp <= 0) reasons.push('SBP <= 0 mmHg (severe hypotension / pulseless)');
    if (shock_index !== null && shock_index > 0.9) {
      reasons.push(`Shock Index ${shock_index.toFixed(2)} > 0.9`);
    }
    if (gcs <= 12) reasons.push(`GCS ${gcs} <= 12`);
    if (spo2 < 92) reasons.push(`SpO2 ${spo2}% < 92%`);
    if (heavy_bleeding) reasons.push('Active heavy bleeding');

    vitalsCaps = ['icu', 'oxygen', 'blood_bank', 'trauma_surgeon'];
    if (head_injury) {
      vitalsCaps.push('neurosurgery');
      reasons.push('Head injury reported (neurosurgery required)');
    }
  } else if ((shock_index !== null && shock_index > 0.7) || gcs === 13) {
    vitalsSeverity = 'MODERATE';
    if (shock_index !== null && shock_index > 0.7) {
      reasons.push(`Shock Index ${shock_index.toFixed(2)} > 0.7`);
    }
    if (gcs === 13) reasons.push('GCS = 13');
    vitalsCaps = ['basic_er', 'oxygen', 'ct_scan'];
  } else {
    reasons.push('Vitals within stable thresholds');
  }

  const finalSeverity = escalateSeverity(
    vitalsSeverity,
    symptomAnalysis.detected_severity
  );

  const capSet = new Set<string>([
    ...vitalsCaps,
    ...symptomAnalysis.required_capabilities,
  ]);
  if (head_injury) {
    capSet.add('neurosurgery');
  }

  const detectedCues = symptomAnalysis.detected_cues.map((c) => c.label);
  for (const cueLabel of detectedCues) {
    reasons.push(`Symptom cue: ${cueLabel}`);
  }

  return {
    severity: finalSeverity,
    shock_index,
    required_capabilities: Array.from(capSet),
    reasons,
    detected_cues: detectedCues,
  };
}

/**
 * Checks whether a hospital satisfies all required capabilities and
 * corresponding live availability toggles.
 */
export function hospitalMatchesRequirements(
  hospital: Hospital,
  requiredCapabilities: string[]
): boolean {
  if (!hospital.accepting_trauma) return false;

  const caps = new Set(hospital.capabilities ?? []);
  for (const req of requiredCapabilities) {
    if (!caps.has(req)) return false;
  }

  if (requiredCapabilities.includes('icu') && !hospital.icu_available) {
    return false;
  }
  if (requiredCapabilities.includes('oxygen') && !hospital.oxygen_available) {
    return false;
  }
  if (requiredCapabilities.includes('blood_bank') && !hospital.blood_bank_available) {
    return false;
  }

  return true;
}

/**
 * Filters hospitals by capability + availability toggles, ranks by Haversine distance
 * from the crash site, and returns up to `limit` (default 4) candidate hospital IDs.
 */
export function matchHospitalCandidates(
  hospitals: Hospital[],
  requiredCapabilities: string[],
  crashLat: number,
  crashLng: number,
  limit = 4
): RankedHospital[] {
  const eligible = hospitals.filter((h) =>
    hospitalMatchesRequirements(h, requiredCapabilities)
  );

  const ranked = eligible
    .map((hospital) => {
      const distance_km = Number(
        haversineDistanceKm(crashLat, crashLng, hospital.lat, hospital.lng).toFixed(2)
      );
      const eta_minutes = Math.max(1, Math.round((distance_km / 40) * 60));
      return { hospital, distance_km, eta_minutes };
    })
    .sort((a, b) => a.distance_km - b.distance_km);

  return ranked.slice(0, limit);
}

/**
 * Ranks capability-matched hospitals by real driving time along actual roads
 * using `computeRoadRoute` (OSRM primary + FOSSGIS fallback), returning top `limit`.
 */
export async function matchHospitalCandidatesByRoad(
  hospitals: Hospital[],
  requiredCapabilities: string[],
  crashLat: number,
  crashLng: number,
  limit = 4
): Promise<RankedHospital[]> {
  const preFiltered = matchHospitalCandidates(
    hospitals,
    requiredCapabilities,
    crashLat,
    crashLng,
    6
  );
  if (preFiltered.length === 0) return [];

  const withRoad = await Promise.all(
    preFiltered.map(async (item) => {
      const road = await computeRoadRoute(
        crashLat,
        crashLng,
        item.hospital.lat,
        item.hospital.lng
      );
      return {
        hospital: item.hospital,
        distance_km: road.distance_km,
        eta_minutes: road.duration_min,
      };
    })
  );

  return withRoad
    .sort((a, b) =>
      a.eta_minutes !== b.eta_minutes
        ? a.eta_minutes - b.eta_minutes
        : a.distance_km - b.distance_km
    )
    .slice(0, limit);
}

/**
 * Finds the nearest Government Trauma Center (`is_govt_trauma = true`) as a
 * guaranteed fallback when no matched candidates remain.
 */
export function findNearestGovtTrauma(
  hospitals: Hospital[],
  crashLat: number,
  crashLng: number
): Hospital | null {
  const govtCenters = hospitals.filter((h) => h.is_govt_trauma);
  if (govtCenters.length === 0) return null;

  return govtCenters.reduce((nearest, current) => {
    const nearestDist = haversineDistanceKm(crashLat, crashLng, nearest.lat, nearest.lng);
    const currentDist = haversineDistanceKm(crashLat, crashLng, current.lat, current.lng);
    return currentDist < nearestDist ? current : nearest;
  });
}
