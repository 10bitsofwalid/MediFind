// frontend/src/features/customer/utils/geoUtils.ts

/**
 * Standard known area coordinates in Dhaka for manual area text fallback
 */
export const DHAKA_AREA_COORDINATES: Record<string, { lat: number; lng: number }> = {
  dhanmondi: { lat: 23.7461, lng: 90.3742 },
  gulshan: { lat: 23.7925, lng: 90.4078 },
  banani: { lat: 23.7937, lng: 90.4043 },
  mirpur: { lat: 23.8071, lng: 90.3686 },
  uttara: { lat: 23.8759, lng: 90.3795 },
  mohammadpur: { lat: 23.7542, lng: 90.3616 },
  motijheel: { lat: 23.7331, lng: 90.4175 },
  shahbagh: { lat: 23.7388, lng: 90.3956 },
  badda: { lat: 23.7806, lng: 90.4267 },
  bashundhara: { lat: 23.8191, lng: 90.4526 },
  baridhara: { lat: 23.8041, lng: 90.4219 },
  farmgate: { lat: 23.7561, lng: 90.3872 },
  khilgaon: { lat: 23.7512, lng: 90.4259 },
  rampura: { lat: 23.7618, lng: 90.4210 },
  tejgaon: { lat: 23.7634, lng: 90.3935 },
  lalmatia: { lat: 23.7549, lng: 90.3687 },
  kalabagan: { lat: 23.7495, lng: 90.3802 },
  panthapath: { lat: 23.7525, lng: 90.3847 },
  moghbazar: { lat: 23.7494, lng: 90.4036 },
  malibagh: { lat: 23.7498, lng: 90.4139 },
  wari: { lat: 23.7191, lng: 90.4178 },
  jatrabari: { lat: 23.7104, lng: 90.4350 },
};

export const DEFAULT_DHAKA_COORDS = { lat: 23.7461, lng: 90.3742 };

/**
 * Calculates great-circle distance between two coordinates in kilometers using Haversine formula.
 */
export function calculateDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  if (lat1 === lat2 && lon1 === lon2) return 0;

  const R = 6371; // Earth's radius in kilometers
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const d = R * c;
  // Preserve sub-100m precision for pharmacies under 1 km
  return d < 1 ? Math.round(d * 100) / 100 : Math.round(d * 10) / 10;
}

/**
 * Checks if an area string matches a known Dhaka area in DHAKA_AREA_COORDINATES.
 */
export function hasKnownAreaMatch(areaText?: string): boolean {
  if (!areaText) return false;
  const lower = areaText.toLowerCase();
  return Object.keys(DHAKA_AREA_COORDINATES).some((key) => lower.includes(key));
}

/**
 * Resolves coordinates from an area name string.
 */
export function resolveAreaCoordinates(areaText?: string): { lat: number; lng: number } {
  if (!areaText) return DEFAULT_DHAKA_COORDS;
  const lower = areaText.toLowerCase();

  for (const [key, coords] of Object.entries(DHAKA_AREA_COORDINATES)) {
    if (lower.includes(key)) {
      return coords;
    }
  }

  return DEFAULT_DHAKA_COORDS;
}

const FORWARD_GEOCODE_CACHE = new Map<string, { lat: number; lng: number } | null>();

/**
 * Forward-geocodes a user-entered area name into exact coordinates.
 * Uses DHAKA_AREA_COORDINATES immediately for known areas and caches Nominatim lookups.
 */
export async function forwardGeocodeArea(
  areaText?: string
): Promise<{ lat: number; lng: number } | null> {
  const trimmed = areaText?.trim();
  if (!trimmed || trimmed.toLowerCase().includes('current location')) return null;

  if (hasKnownAreaMatch(trimmed)) {
    return resolveAreaCoordinates(trimmed);
  }

  const cacheKey = trimmed.toLowerCase();
  if (FORWARD_GEOCODE_CACHE.has(cacheKey)) {
    return FORWARD_GEOCODE_CACHE.get(cacheKey) ?? null;
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 4000) : null;

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(
      trimmed
    )}&limit=1`;
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller?.signal,
    });
    if (response.ok) {
      const results = (await response.json()) as Array<{ lat?: string; lon?: string }>;
      if (Array.isArray(results) && results.length > 0) {
        const lat = Number(results[0].lat);
        const lng = Number(results[0].lon);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          const coords = { lat, lng };
          FORWARD_GEOCODE_CACHE.set(cacheKey, coords);
          return coords;
        }
      }
    }
  } catch {
    // Fallback to null
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  FORWARD_GEOCODE_CACHE.set(cacheKey, null);
  return null;
}

function findNearestKnownAreaName(lat: number, lng: number, maxKm = 3.0): string | null {
  let closestKey: string | null = null;
  let closestDist = Infinity;

  for (const [key, coords] of Object.entries(DHAKA_AREA_COORDINATES)) {
    const dist = calculateDistanceKm(lat, lng, coords.lat, coords.lng);
    if (dist < closestDist) {
      closestDist = dist;
      closestKey = key;
    }
  }

  if (closestKey && closestDist <= maxKm) {
    const titleCased = closestKey.replace(/\b\w/g, (c) => c.toUpperCase());
    return `${titleCased}, Dhaka`;
  }
  return null;
}

/**
 * Reverse-geocodes GPS coordinates into a concise human-readable location name.
 * Falls back to nearest known neighborhood or formatted coordinates if offline.
 */
export async function reverseGeocodeLocation(lat: number, lng: number): Promise<string> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 4000) : null;

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat
    )}&lon=${encodeURIComponent(lng)}&zoom=16&addressdetails=1`;

    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller?.signal,
    });

    if (response.ok) {
      const data = (await response.json()) as {
        display_name?: string;
        address?: Record<string, string | undefined>;
      };
      const addr = data?.address;
      if (addr) {
        const localPart =
          addr.neighbourhood ||
          addr.suburb ||
          addr.quarter ||
          addr.road ||
          addr.village ||
          addr.hamlet ||
          addr.city_district ||
          addr.county;
        const cityPart =
          addr.city ||
          addr.town ||
          addr.municipality ||
          addr.state_district ||
          addr.state;

        const parts: string[] = [];
        if (localPart && localPart.trim()) parts.push(localPart.trim());
        if (
          cityPart &&
          cityPart.trim() &&
          cityPart.trim().toLowerCase() !== (localPart || '').trim().toLowerCase()
        ) {
          parts.push(cityPart.trim());
        }
        if (parts.length > 0) {
          return parts.join(', ');
        }
      }

      if (typeof data?.display_name === 'string' && data.display_name.trim()) {
        const segments = data.display_name
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 2);
        if (segments.length > 0) {
          return segments.join(', ');
        }
      }
    }
  } catch {
    // Network / CORS / timeout fallback below
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  return findNearestKnownAreaName(lat, lng) || `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

