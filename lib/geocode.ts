const NOMINATIM_HEADERS = {
  'User-Agent': 'PulseEmergencyTriage/1.0',
  Accept: 'application/json',
};

export interface GeocodePlaceResult {
  display_name: string;
  short_name: string;
  lat: number;
  lng: number;
}

const reverseCache = new Map<string, { address: string; raw: unknown | null }>();
const searchCache = new Map<string, GeocodePlaceResult[]>();

function formatReadableAddress(
  addr: Record<string, string | undefined> | undefined,
  displayName?: string
): string | null {
  if (!addr) return displayName ?? null;
  const road =
    addr.road ||
    addr.pedestrian ||
    addr.highway ||
    addr.amenity ||
    addr.building;
  const locality =
    addr.suburb ||
    addr.neighbourhood ||
    addr.village ||
    addr.town ||
    addr.city_district;
  const city = addr.city || addr.state_district || addr.county;
  const statePost = [addr.state, addr.postcode].filter(Boolean).join(' ');

  const parts = [road, locality, city, statePost].filter(
    (p): p is string => Boolean(p && p.trim().length > 0)
  );
  if (parts.length > 0) {
    // Deduplicate adjacent identical names
    return parts.filter((p, i) => i === 0 || p !== parts[i - 1]).join(', ');
  }
  return displayName ?? null;
}

export async function reverseGeocode(
  lat: number,
  lng: number,
  timeoutMs = 3500
): Promise<{ address: string; raw: unknown | null }> {
  const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
  const cached = reverseCache.get(key);
  if (cached) return cached;

  const fallback = {
    address: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
    raw: null,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort('timeout'), timeoutMs);

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`;
    const res = await fetch(url, {
      headers: NOMINATIM_HEADERS,
      signal: controller.signal,
    });
    if (!res.ok) return fallback;

    const raw = (await res.json()) as {
      display_name?: string;
      address?: Record<string, string | undefined>;
    };
    const formatted =
      formatReadableAddress(raw.address, raw.display_name) ?? fallback.address;

    const result = { address: formatted, raw };
    reverseCache.set(key, result);
    return result;
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

export async function searchPlaces(
  query: string,
  timeoutMs = 3500
): Promise<GeocodePlaceResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const cacheKey = trimmed.toLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort('timeout'), timeoutMs);

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(
      trimmed
    )}&countrycodes=in&viewbox=79.92,13.13,80.32,12.63&bounded=1&limit=5&addressdetails=1`;

    const res = await fetch(url, {
      headers: NOMINATIM_HEADERS,
      signal: controller.signal,
    });
    if (!res.ok) return [];

    const data = (await res.json()) as Array<{
      display_name: string;
      name?: string;
      lat: string;
      lon: string;
      address?: Record<string, string | undefined>;
    }>;

    const results: GeocodePlaceResult[] = (data ?? [])
      .map((item) => {
        const lat = Number(item.lat);
        const lng = Number(item.lon);
        const shortName =
          item.name ||
          formatReadableAddress(item.address, item.display_name) ||
          item.display_name;
        return {
          display_name: item.display_name,
          short_name: shortName,
          lat,
          lng,
        };
      })
      .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng));

    searchCache.set(cacheKey, results);
    return results;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
