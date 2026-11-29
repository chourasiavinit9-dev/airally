/**
 * OpenAQ v3 ground-station discovery, freshness filtering (24h active / 3h live current gate),
 * and proximity sorting helpers.
 */
import { z } from 'zod';
import {
  EXTENDED_UPSTREAM_TIMEOUT_MS,
  OPENAQ_CACHE_TTL_MS,
  OPENAQ_LIVE_CURRENT_AGE_MS,
  OPENAQ_MAX_PLAUSIBLE_PM25,
  OPENAQ_MAX_STATION_AGE_MS,
  OPENAQ_SEARCH_RADIUS_METERS,
  OPENAQ_STATION_LIMIT,
} from '../constants.ts';
import { aqiToLevel, pm25ToUsAqi } from '../exposure.ts';
import { StationReadingSchema, type StationReading } from '../types.ts';
import {
  cacheGet,
  cacheSet,
  fetchJsonWithTimeoutRetry,
  haversineKm,
  logDataWarning,
  makeCacheKey,
  withCoalescing,
} from './shared.ts';

const OpenAqLocationsSchema = z.object({
  results: z
    .array(
      z.object({
        id: z.number(),
        name: z.string(),
        coordinates: z
          .object({
            latitude: z.number(),
            longitude: z.number(),
          })
          .optional(),
        datetimeLast: z
          .object({
            utc: z.string().nullable().optional(),
          })
          .nullable()
          .optional(),
        sensors: z
          .array(
            z.object({
              id: z.number(),
              parameter: z.object({
                id: z.number().optional(),
                name: z.string(),
              }),
            }),
          )
          .optional(),
      }),
    )
    .optional(),
});

const OpenAqLatestSchema = z.object({
  results: z
    .array(
      z.object({
        sensorsId: z.number().optional(),
        value: z.number().nullable().optional(),
        datetime: z
          .object({
            utc: z.string().optional(),
          })
          .optional(),
      }),
    )
    .optional(),
});

const inflightStations = new Map<string, Promise<StationReading[]>>();

/**
 * Returns `true` if a station reading is fresh enough to be shown as the live current value.
 * Freshness threshold: {@link OPENAQ_LIVE_CURRENT_AGE_MS} (3 hours).
 */
export function isStationFreshForLiveCurrent(
  station: { timestamp?: string | null } | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!station?.timestamp) return false;
  const ts = Date.parse(station.timestamp);
  return Number.isFinite(ts) && nowMs - ts <= OPENAQ_LIVE_CURRENT_AGE_MS;
}

/**
 * Filters OpenAQ locations to those with a fresh `datetimeLast` timestamp (<=24 h),
 * then sorts them by ascending Haversine distance from `(lat, lng)`.
 */
export function selectFreshOpenAqLocations<
  T extends {
    id: number;
    name: string;
    coordinates?: { latitude: number; longitude: number };
    datetimeLast?: { utc?: string | null } | null;
  },
>(locations: T[], lat: number, lng: number, nowMs = Date.now()): T[] {
  return locations
    .filter((loc) => {
      if (!loc.coordinates) return false;
      const lastUtc = loc.datetimeLast?.utc;
      if (!lastUtc) return false;
      const ts = Date.parse(lastUtc);
      return Number.isFinite(ts) && nowMs - ts <= OPENAQ_MAX_STATION_AGE_MS;
    })
    .sort((a, b) => {
      const aCoord = a.coordinates;
      const bCoord = b.coordinates;
      if (!aCoord || !bCoord) return 0;
      return (
        haversineKm(lat, lng, aCoord.latitude, aCoord.longitude) -
        haversineKm(lat, lng, bCoord.latitude, bCoord.longitude)
      );
    });
}

/**
 * Selects the most-recent valid PM2.5 measurement from an OpenAQ `/latest` response.
 * Filters out negative values, implausible spikes (>2000 ug/m3), and stale readings (>24 h).
 * @returns The freshest matching result, or `null` if none qualify.
 */
export function selectNewestValidPm25Reading<
  T extends {
    sensorsId?: number;
    value?: number | null;
    datetime?: { utc?: string };
  },
>(results: T[], pm25SensorIds: Set<number>, nowMs = Date.now()): T | null {
  const candidates = results.filter((r) => {
    if (
      typeof r.value !== 'number' ||
      !Number.isFinite(r.value) ||
      r.value < 0 ||
      r.value > OPENAQ_MAX_PLAUSIBLE_PM25
    ) {
      return false;
    }
    if (pm25SensorIds.size > 0 && (r.sensorsId === undefined || !pm25SensorIds.has(r.sensorsId))) {
      return false;
    }
    const utc = r.datetime?.utc;
    if (!utc) return false;
    const ts = Date.parse(utc);
    return Number.isFinite(ts) && nowMs - ts <= OPENAQ_MAX_STATION_AGE_MS;
  });
  candidates.sort((a, b) => Date.parse(b.datetime?.utc ?? '') - Date.parse(a.datetime?.utc ?? ''));
  return candidates[0] ?? null;
}

type OpenAqLocation = NonNullable<z.infer<typeof OpenAqLocationsSchema>['results']>[number];

async function fetchStationReading(
  loc: OpenAqLocation,
  lat: number,
  lng: number,
  apiKey: string,
): Promise<StationReading | null> {
  if (!loc.coordinates) return null;
  const pm25SensorIds = new Set(
    (loc.sensors ?? [])
      .filter((s) => s.parameter.name.toLowerCase() === 'pm25' || s.parameter.id === 2)
      .map((s) => s.id),
  );
  try {
    const latestUrl = `https://api.openaq.org/v3/locations/${loc.id}/latest`;
    const rawLatest = await fetchJsonWithTimeoutRetry(
      latestUrl,
      { headers: { 'X-API-Key': apiKey } },
      EXTENDED_UPSTREAM_TIMEOUT_MS,
      1,
    );
    const parsedLatest = OpenAqLatestSchema.parse(rawLatest);
    const match = selectNewestValidPm25Reading(parsedLatest.results ?? [], pm25SensorIds);
    if (!match || typeof match.value !== 'number') return null;

    const aqi = pm25ToUsAqi(match.value);
    return {
      id: loc.id,
      name: loc.name,
      lat: loc.coordinates.latitude,
      lng: loc.coordinates.longitude,
      distanceKm: haversineKm(lat, lng, loc.coordinates.latitude, loc.coordinates.longitude),
      pm25: Math.round(match.value * 10) / 10,
      aqi,
      level: aqiToLevel(aqi),
      timestamp: match.datetime?.utc ?? new Date().toISOString(),
    };
  } catch (err: unknown) {
    logDataWarning('[openaq] station /latest skipped:', err);
    return null;
  }
}

/** Fetches active nearby OpenAQ v3 PM2.5 stations within 25 km sorted by proximity. */
export async function fetchNearestOpenAqStations(
  lat: number,
  lng: number,
): Promise<StationReading[]> {
  const apiKey = process.env.OPENAQ_API_KEY?.trim();
  if (!apiKey) return [];

  const cacheKey = makeCacheKey('openaq', { lat: lat.toFixed(3), lng: lng.toFixed(3) });
  const cached = cacheGet(cacheKey, z.array(StationReadingSchema));
  if (cached) return cached;

  return withCoalescing(inflightStations, cacheKey, async () => {
    try {
      // Request up to 25 nearby locations so decommissioned sensors don't crowd out active stations.
      const locUrl = `https://api.openaq.org/v3/locations?coordinates=${lat.toFixed(4)},${lng.toFixed(4)}&radius=${OPENAQ_SEARCH_RADIUS_METERS}&parameters_id=2&limit=${OPENAQ_STATION_LIMIT}`;
      const rawLocs = await fetchJsonWithTimeoutRetry(locUrl, {
        headers: { 'X-API-Key': apiKey },
      });
      const parsedLocs = OpenAqLocationsSchema.parse(rawLocs);
      const activeLocations = selectFreshOpenAqLocations(parsedLocs.results ?? [], lat, lng);

      const stationResults = await Promise.all(
        activeLocations.slice(0, 4).map((loc) => fetchStationReading(loc, lat, lng, apiKey)),
      );

      const readings = stationResults.filter((r): r is StationReading => r !== null);
      readings.sort((a, b) => a.distanceKm - b.distanceKm);
      cacheSet(cacheKey, readings, OPENAQ_CACHE_TTL_MS);
      return readings;
    } catch (err: unknown) {
      logDataWarning('[openaq] station discovery failed:', err);
      return [];
    }
  });
}
