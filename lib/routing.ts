export interface RoadRouteStep {
  instruction: string;
  road_name: string;
  distance_m: number;
}

export interface RoadRouteResult {
  source: 'osrm_real_road' | 'straight_fallback';
  distance_km: number;
  duration_min: number;
  geometry: {
    type: 'LineString';
    coordinates: Array<[number, number]>;
  };
  steps: RoadRouteStep[];
}

interface OsrmStep {
  distance: number;
  name?: string;
  maneuver?: {
    type?: string;
    modifier?: string;
  };
}

interface OsrmResponse {
  routes?: Array<{
    distance: number;
    duration: number;
    geometry?: {
      type: 'LineString';
      coordinates: Array<[number, number]>;
    };
    legs?: Array<{
      steps?: OsrmStep[];
    }>;
  }>;
}

const EARTH_RADIUS_KM = 6371;

function straightDistanceKm(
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
  return EARTH_RADIUS_KM * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function formatStepInstruction(step: OsrmStep): string {
  const type = step.maneuver?.type ?? 'continue';
  const mod = step.maneuver?.modifier ? ` ${step.maneuver.modifier}` : '';
  const road = step.name && step.name.trim() ? ` onto ${step.name}` : '';
  if (type === 'arrive') return 'Arrive at destination';
  if (type === 'depart') return `Depart${road}`;
  return `${type.charAt(0).toUpperCase() + type.slice(1)}${mod}${road}`;
}

async function fetchOsrmServer(
  baseUrl: string,
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
  timeoutMs = 3000
): Promise<RoadRouteResult | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort('timeout'), timeoutMs);

  try {
    const url = `${baseUrl}/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson&steps=true`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;

    const data = (await res.json()) as OsrmResponse;
    const route = data.routes?.[0];
    if (!route?.geometry?.coordinates?.length) return null;

    const rawSteps = route.legs?.[0]?.steps ?? [];
    const steps: RoadRouteStep[] = rawSteps.map((s) => ({
      instruction: formatStepInstruction(s),
      road_name: s.name?.trim() || 'Unnamed road',
      distance_m: Math.round(s.distance ?? 0),
    }));

    return {
      source: 'osrm_real_road',
      distance_km: Number((route.distance / 1000).toFixed(2)),
      duration_min: Math.max(1, Math.round(route.duration / 60)),
      geometry: {
        type: 'LineString',
        coordinates: route.geometry.coordinates,
      },
      steps,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Computes a real road route using OSRM primary with automatic FOSSGIS fallback,
 * falling back to a dashed straight line only when both servers are unreachable.
 */
export async function computeRoadRoute(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): Promise<RoadRouteResult> {
  const primary = await fetchOsrmServer(
    'https://router.project-osrm.org/route/v1/driving',
    fromLat,
    fromLng,
    toLat,
    toLng,
    3000
  );
  if (primary) return primary;

  const secondary = await fetchOsrmServer(
    'https://routing.openstreetmap.de/routed-car/route/v1/driving',
    fromLat,
    fromLng,
    toLat,
    toLng,
    3000
  );
  if (secondary) return secondary;

  const straightKm = straightDistanceKm(fromLat, fromLng, toLat, toLng);
  const roadKm = Number((straightKm * 1.25).toFixed(2));
  const durationMin = Math.max(1, Math.round((roadKm / 40) * 60));

  return {
    source: 'straight_fallback',
    distance_km: roadKm,
    duration_min: durationMin,
    geometry: {
      type: 'LineString',
      coordinates: [
        [fromLng, fromLat],
        [toLng, toLat],
      ],
    },
    steps: [
      {
        instruction: 'Proceed directly toward destination (offline fallback)',
        road_name: 'Direct corridor',
        distance_m: Math.round(roadKm * 1000),
      },
    ],
  };
}
