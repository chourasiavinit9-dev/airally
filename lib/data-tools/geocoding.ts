/**
 * Server-side forward city geocoding (Open-Meteo) and reverse coordinate lookup
 * (Nominatim) with LRU caching, request coalescing, and offline fallback city matches.
 */
import { z } from 'zod';
import { GEOCODE_CACHE_TTL_MS, REVGEO_CACHE_TTL_MS } from '../constants.ts';
import { GeocodeResultSchema, ReverseGeocodeSchema, type GeocodeResult } from '../types.ts';
import {
  cacheGet,
  cacheSet,
  fetchJsonWithTimeoutRetry,
  logDataWarning,
  makeCacheKey,
  withCoalescing,
} from './shared.ts';

const FALLBACK_CITIES: readonly GeocodeResult[] = [
  { name: 'Asansol', admin1: 'West Bengal', country: 'India', lat: 23.6889, lng: 86.9661 },
  { name: 'New Delhi', admin1: 'Delhi', country: 'India', lat: 28.6139, lng: 77.209 },
  { name: 'Kolkata', admin1: 'West Bengal', country: 'India', lat: 22.5726, lng: 88.3639 },
  { name: 'Durgapur', admin1: 'West Bengal', country: 'India', lat: 23.5204, lng: 87.3119 },
  { name: 'Patna', admin1: 'Bihar', country: 'India', lat: 25.5941, lng: 85.1376 },
  { name: 'Kanpur', admin1: 'Uttar Pradesh', country: 'India', lat: 26.4499, lng: 80.3319 },
  { name: 'Lucknow', admin1: 'Uttar Pradesh', country: 'India', lat: 26.8467, lng: 80.9462 },
  { name: 'Dhanbad', admin1: 'Jharkhand', country: 'India', lat: 23.7957, lng: 86.4304 },
  { name: 'Gurugram', admin1: 'Haryana', country: 'India', lat: 28.4595, lng: 77.0266 },
  { name: 'Noida', admin1: 'Uttar Pradesh', country: 'India', lat: 28.5355, lng: 77.391 },
  { name: 'Mumbai', admin1: 'Maharashtra', country: 'India', lat: 19.076, lng: 72.8777 },
  { name: 'Bengaluru', admin1: 'Karnataka', country: 'India', lat: 12.9716, lng: 77.5946 },
];

const OpenMeteoGeocodeSchema = z.object({
  results: z
    .array(
      z.object({
        name: z.string(),
        admin1: z.string().optional(),
        country: z.string().optional(),
        latitude: z.number(),
        longitude: z.number(),
      }),
    )
    .optional(),
});

const NominatimReverseSchema = z.object({
  display_name: z.string().optional(),
  address: z
    .object({
      city: z.string().optional(),
      town: z.string().optional(),
      village: z.string().optional(),
      suburb: z.string().optional(),
      state_district: z.string().optional(),
      county: z.string().optional(),
      state: z.string().optional(),
      postcode: z.string().optional(),
    })
    .optional(),
});

const inflightGeocode = new Map<string, Promise<{ results: GeocodeResult[]; demoMode: boolean }>>();
const inflightReverseGeocode = new Map<
  string,
  Promise<{ city: string; admin1?: string; pincode: string; lat: number; lng: number }>
>();

function formatReverseAddress(
  addr: z.infer<typeof NominatimReverseSchema>['address'],
  lat: number,
  lng: number,
) {
  const rec = addr ?? {};
  const locality =
    [rec.city, rec.town, rec.village, rec.suburb, rec.state_district, rec.county].find(
      (v): v is string => typeof v === 'string' && v.length > 0,
    ) ?? `Location (${lat.toFixed(2)}, ${lng.toFixed(2)})`;
  const admin1 = rec.state;
  const hasState =
    typeof admin1 === 'string' && locality.toLowerCase().includes(admin1.toLowerCase());
  const city = admin1 && !hasState ? `${locality}, ${admin1}` : locality;
  const pincode = (rec.postcode ?? '').replace(/\s+/g, '').slice(0, 12);
  return { city, admin1, pincode, lat, lng };
}

/**
 * Reverse-geocodes GPS coordinates into a human-readable city, state, and pincode via Nominatim.
 */
export async function reverseGeocodeCoords(
  lat: number,
  lng: number,
): Promise<{ city: string; admin1?: string; pincode: string; lat: number; lng: number }> {
  const cacheKey = makeCacheKey('revgeo', { lat: lat.toFixed(3), lng: lng.toFixed(3) });
  const cached = cacheGet(cacheKey, ReverseGeocodeSchema);
  if (cached) return cached;

  return withCoalescing(inflightReverseGeocode, cacheKey, async () => {
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}`;
      const raw = await fetchJsonWithTimeoutRetry(url, {
        headers: { 'User-Agent': 'AirAlly/1.0 (https://airally-production.up.railway.app)' },
      });
      const parsed = NominatimReverseSchema.parse(raw);
      const out = formatReverseAddress(parsed.address, lat, lng);
      cacheSet(cacheKey, out, REVGEO_CACHE_TTL_MS);
      return out;
    } catch (err: unknown) {
      logDataWarning('[revgeo] Nominatim lookup failed, using coordinate label:', err);
      return {
        city: `My Location (${lat.toFixed(2)}, ${lng.toFixed(2)})`,
        pincode: '',
        lat,
        lng,
      };
    }
  });
}

async function fetchUpstreamCities(cleanQuery: string): Promise<GeocodeResult[] | null> {
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cleanQuery)}&count=6&language=en&format=json`;
    const raw = await fetchJsonWithTimeoutRetry(url);
    const parsed = OpenMeteoGeocodeSchema.parse(raw);
    if (!parsed.results || parsed.results.length === 0) return null;
    return parsed.results.map((r) =>
      GeocodeResultSchema.parse({
        name: r.name,
        admin1: r.admin1,
        country: r.country,
        lat: r.latitude,
        lng: r.longitude,
      }),
    );
  } catch (err: unknown) {
    logDataWarning('[geocode] upstream search failed, using curated cities:', err);
    return null;
  }
}

/**
 * Geocodes a city name query against Open-Meteo Geocoding API.
 * Returns static fallback cities on empty query, upstream failure, or when `DEMO_MODE` is active.
 */
export async function searchCities(
  query: string,
): Promise<{ results: GeocodeResult[]; demoMode: boolean }> {
  const clean = query.trim();
  if (!clean) {
    return { results: FALLBACK_CITIES.slice(0, 6), demoMode: false };
  }

  const forceDemo = process.env.DEMO_MODE === 'true';
  const cacheKey = makeCacheKey('geocode', clean.toLowerCase());
  const cached = cacheGet(cacheKey, z.array(GeocodeResultSchema));
  if (cached) return { results: cached, demoMode: false };

  return withCoalescing(inflightGeocode, cacheKey, async () => {
    if (!forceDemo) {
      const mapped = await fetchUpstreamCities(clean);
      if (mapped) {
        cacheSet(cacheKey, mapped, GEOCODE_CACHE_TTL_MS);
        return { results: mapped, demoMode: false };
      }
    }

    const lower = clean.toLowerCase();
    const localMatches = FALLBACK_CITIES.filter(
      (c) =>
        c.name.toLowerCase().includes(lower) ||
        (c.admin1 && c.admin1.toLowerCase().includes(lower)),
    );
    return {
      results: localMatches.length > 0 ? localMatches : FALLBACK_CITIES.slice(0, 5),
      demoMode: true,
    };
  });
}
