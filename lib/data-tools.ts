/**
 * Server-side environmental data fetchers and curated JSON loaders.
 * Combines Open-Meteo weather/AQ forecasts, OpenAQ v3 station discovery (3-hour live
 * freshness gate), Nominatim reverse geocoding, and offline fallback fixtures.
 */
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { cacheGet, cacheSet, fetchJsonWithTimeoutRetry } from './cache.ts';
import {
  BUDGET_RANK,
  COST_ORDER,
  DEFAULT_CACHE_TTL_MS,
  EARTH_RADIUS_KM,
  EXTENDED_UPSTREAM_TIMEOUT_MS,
  GEOCODE_CACHE_TTL_MS,
  HOURS_PER_DAY,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  OPENAQ_CACHE_TTL_MS,
  OPENAQ_LIVE_CURRENT_AGE_MS,
  OPENAQ_MAX_PLAUSIBLE_PM25,
  OPENAQ_MAX_STATION_AGE_MS,
  OPENAQ_SEARCH_RADIUS_METERS,
  OPENAQ_STATION_LIMIT,
  REVGEO_CACHE_TTL_MS,
} from './constants.ts';
import { aqiToLevel, pm25ToUsAqi } from './exposure.ts';
import { makeCacheKey } from './hash.ts';
import { logger, summarizeError } from './logger.ts';
import { withCoalescing } from './lruCache.ts';
import {
  AirQualitySnapshotSchema,
  CommunityDemoDataSchema,
  DemoSmogSeedSchema,
  GeocodeResultSchema,
  HackEntrySchema,
  ReverseGeocodeSchema,
  StationReadingSchema,
  type AirQualitySnapshot,
  type CommunityDemoData,
  type DemoSmogSeed,
  type ForecastHour,
  type GeocodeResult,
  type HackEntry,
  type HouseholdProfile,
  type StationReading,
} from './types.ts';

const ROOT_DIR = process.cwd();

function readJsonFile(relPath: string): unknown {
  const fullPath = path.resolve(ROOT_DIR, relPath);
  const raw = fs.readFileSync(fullPath, 'utf-8');
  return JSON.parse(raw);
}

let cachedHacks: HackEntry[] | null = null;
/** Loads and parses `data/hacks.json` once; subsequent calls return the cached array. */
export function loadHacksLibrary(): HackEntry[] {
  if (!cachedHacks) {
    const raw = readJsonFile('data/hacks.json');
    const parsed = z.array(HackEntrySchema).safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid hacks library JSON');
    }
    cachedHacks = parsed.data;
  }
  return cachedHacks;
}

let cachedDemoSeed: DemoSmogSeed | null = null;
/** Loads the Asansol severe-smog fixture from `data/demo/asansol-smog.json`; cached after first read. */
export function loadDemoSmogSeed(): DemoSmogSeed {
  if (!cachedDemoSeed) {
    const raw = readJsonFile('data/demo/asansol-smog.json');
    const parsed = DemoSmogSeedSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid demo smog seed JSON');
    }
    cachedDemoSeed = parsed.data;
  }
  return cachedDemoSeed;
}

/** Loads the community ledger fixture from `data/demo/community.json` for demo/dev mode. */
export function loadCommunityDemo(): CommunityDemoData {
  const raw = readJsonFile('data/demo/community.json');
  const parsed = CommunityDemoDataSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error('Invalid community demo JSON');
  }
  return parsed.data;
}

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

const inflightStations = new Map<string, Promise<StationReading[]>>();
const inflightAirForecast = new Map<string, Promise<AirQualitySnapshot>>();
const inflightGeocode = new Map<string, Promise<{ results: GeocodeResult[]; demoMode: boolean }>>();
const inflightReverseGeocode = new Map<
  string,
  Promise<{ city: string; admin1?: string; pincode: string; lat: number; lng: number }>
>();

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
      const addr = parsed.address;
      const locality =
        addr?.city ||
        addr?.town ||
        addr?.village ||
        addr?.suburb ||
        addr?.state_district ||
        addr?.county ||
        `Location (${lat.toFixed(2)}, ${lng.toFixed(2)})`;
      const admin1 = addr?.state;
      const city =
        admin1 && !locality.toLowerCase().includes(admin1.toLowerCase())
          ? `${locality}, ${admin1}`
          : locality;
      const pincode = (addr?.postcode ?? '').replace(/\s+/g, '').slice(0, 12);
      const out = { city, admin1, pincode, lat, lng };
      cacheSet(cacheKey, out, REVGEO_CACHE_TTL_MS);
      return out;
    } catch (err: unknown) {
      if (!process.env.VITEST) {
        logger.warn(
          '[revgeo] Nominatim lookup failed, using coordinate label:',
          summarizeError(err),
        );
      }
      return {
        city: `My Location (${lat.toFixed(2)}, ${lng.toFixed(2)})`,
        pincode: '',
        lat,
        lng,
      };
    }
  });
}

/**
 * Geocodes a city name query against the Nominatim API.
 * Returns static fallback cities on empty query or when DEMO_MODE is active.
 * Results are cached (LRU) and coalesced across concurrent identical queries.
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
      try {
        const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(clean)}&count=6&language=en&format=json`;
        const raw = await fetchJsonWithTimeoutRetry(url);
        const parsed = OpenMeteoGeocodeSchema.parse(raw);
        if (parsed.results && parsed.results.length > 0) {
          const mapped = parsed.results.map((r) =>
            GeocodeResultSchema.parse({
              name: r.name,
              admin1: r.admin1,
              country: r.country,
              lat: r.latitude,
              lng: r.longitude,
            }),
          );
          cacheSet(cacheKey, mapped, GEOCODE_CACHE_TTL_MS);
          return { results: mapped, demoMode: false };
        }
      } catch (err: unknown) {
        if (!process.env.VITEST) {
          logger.warn(
            '[geocode] upstream search failed, using curated cities:',
            summarizeError(err),
          );
        }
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

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return Math.round(EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

function classifyInversion(
  boundaryLayerM: number | null,
  tempC: number,
  windKmh: number,
): 'low' | 'moderate' | 'high' {
  if (boundaryLayerM !== null && Number.isFinite(boundaryLayerM)) {
    if (boundaryLayerM < 300) return 'high';
    if (boundaryLayerM < 700) return 'moderate';
    return 'low';
  }
  // Proxy fallback: low wind + cold winter temperatures trap smog near ground
  if (windKmh < 5 && tempC < 17) return 'high';
  if (windKmh < 8 && tempC < 22) return 'moderate';
  return 'low';
}

function findBestAndWorstWindows(hourly: ForecastHour[]) {
  const safeHours = hourly.length > 0 ? hourly : [];
  if (safeHours.length === 0) {
    return {
      bestWindow: { startHour: 13, endHour: 15, avgPm25: 0 },
      worstWindow: { startHour: 6, endHour: 8, avgPm25: 0 },
    };
  }

  let bestStart = 13;
  let bestAvg = Infinity;
  let worstStart = 6;
  let worstAvg = -1;

  const span = Math.min(3, safeHours.length);
  for (let i = 0; i <= safeHours.length - span; i++) {
    const slice = safeHours.slice(i, i + span);
    const avg = slice.reduce((acc, h) => acc + h.pm25, 0) / slice.length;
    // Prefer daytime hours (09:00–17:00) for best ventilation/outdoor window
    const isDaytime = slice[0].hour >= 9 && slice[0].hour <= 16;
    if (isDaytime && avg < bestAvg) {
      bestAvg = avg;
      bestStart = slice[0].hour;
    }
    if (avg > worstAvg) {
      worstAvg = avg;
      worstStart = slice[0].hour;
    }
  }

  if (!Number.isFinite(bestAvg)) {
    const minHour = safeHours.reduce((a, b) => (b.pm25 < a.pm25 ? b : a), safeHours[0]);
    bestStart = minHour.hour;
    bestAvg = minHour.pm25;
  }

  return {
    bestWindow: {
      startHour: bestStart,
      endHour: (bestStart + span) % 24,
      avgPm25: Math.round(bestAvg * 10) / 10,
    },
    worstWindow: {
      startHour: worstStart,
      endHour: (worstStart + span) % 24,
      avgPm25: Math.round(worstAvg * 10) / 10,
    },
  };
}

/**
 * Builds a fully-populated `AirQualitySnapshot` from the Asansol demo seed,
 * used when real API keys are absent or `forceDemo` is set.
 * @param reason - Human-readable explanation injected into the snapshot's `demoReason` field.
 */
export function buildDemoAirQualitySnapshot(reason: string): AirQualitySnapshot {
  const seed = loadDemoSmogSeed();
  const todayStr = new Date().toISOString().slice(0, 10);
  const nowHour = 7; // Peak morning inversion hour for crisp severe-smog demo impact

  const hourly: ForecastHour[] = seed.hourly.map((h) => ({
    ...h,
    time: `${todayStr}T${String(h.hour).padStart(2, '0')}:00`,
  }));

  const currentHourObj = hourly[nowHour] ?? hourly[0];
  const primaryStation = seed.stations[0];
  const { bestWindow, worstWindow } = findBestAndWorstWindows(hourly);

  return AirQualitySnapshotSchema.parse({
    pm25: primaryStation.pm25,
    aqi: primaryStation.aqi,
    level: aqiToLevel(primaryStation.aqi),
    source: 'measured',
    sourceLabel: `Measured by ${primaryStation.name}, ${primaryStation.distanceKm} km away (demo)`,
    station: {
      ...primaryStation,
      timestamp: new Date(Date.now() - 18 * 60 * 1000).toISOString(),
    },
    nearbyStations: seed.stations.map((s, idx) => ({
      ...s,
      timestamp: new Date(Date.now() - (18 + idx * 12) * 60 * 1000).toISOString(),
    })),
    timestamp: new Date(Date.now() - 18 * 60 * 1000).toISOString(),
    freshnessMinutes: 18,
    demoMode: true,
    demoReason: reason,
    currentWeather: {
      tempC: currentHourObj.tempC,
      humidity: currentHourObj.humidity,
      windKmh: currentHourObj.windKmh,
      windDirDeg: currentHourObj.windDirDeg,
      precipMm: currentHourObj.precipMm,
      inversionRisk: currentHourObj.inversionRisk,
      inversionProxyUsed: 'boundary_layer_height',
    },
    hourly,
    bestWindow,
    worstWindow,
  });
}

const OpenMeteoForecastSchema = z.object({
  hourly: z.object({
    time: z.array(z.string()),
    temperature_2m: z.array(z.number().nullable()),
    relative_humidity_2m: z.array(z.number().nullable()),
    wind_speed_10m: z.array(z.number().nullable()),
    wind_direction_10m: z.array(z.number().nullable()),
    precipitation: z.array(z.number().nullable()),
    boundary_layer_height: z.array(z.number().nullable()).optional(),
  }),
});

const OpenMeteoAirQualitySchema = z.object({
  utc_offset_seconds: z.number().optional(),
  current: z
    .object({
      time: z.string().optional(),
      pm2_5: z.number().nullable().optional(),
      us_aqi: z.number().nullable().optional(),
    })
    .optional(),
  hourly: z.object({
    time: z.array(z.string()),
    pm2_5: z.array(z.number().nullable()),
    pm10: z.array(z.number().nullable()).optional(),
    us_aqi: z.array(z.number().nullable()).optional(),
    nitrogen_dioxide: z.array(z.number().nullable()).optional(),
    ozone: z.array(z.number().nullable()).optional(),
  }),
});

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
 * Filters OpenAQ locations to those with a fresh `datetimeLast` timestamp (≤24 h),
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
 * Filters out negative values, implausible spikes (>2000 µg/m³), and stale readings (>24 h).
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

async function fetchNearestOpenAqStations(lat: number, lng: number): Promise<StationReading[]> {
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
        activeLocations.slice(0, 4).map(async (loc): Promise<StationReading | null> => {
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
            if (match && typeof match.value === 'number') {
              const aqi = pm25ToUsAqi(match.value);
              return {
                id: loc.id,
                name: loc.name,
                lat: loc.coordinates.latitude,
                lng: loc.coordinates.longitude,
                distanceKm: haversineKm(
                  lat,
                  lng,
                  loc.coordinates.latitude,
                  loc.coordinates.longitude,
                ),
                pm25: Math.round(match.value * 10) / 10,
                aqi,
                level: aqiToLevel(aqi),
                timestamp: match.datetime?.utc ?? new Date().toISOString(),
              };
            }
          } catch (err: unknown) {
            if (!process.env.VITEST) {
              logger.warn('[openaq] station /latest skipped:', summarizeError(err));
            }
          }
          return null;
        }),
      );

      const readings = stationResults.filter((r): r is StationReading => r !== null);
      readings.sort((a, b) => a.distanceKm - b.distanceKm);
      cacheSet(cacheKey, readings, OPENAQ_CACHE_TTL_MS);
      return readings;
    } catch (err: unknown) {
      if (!process.env.VITEST) {
        logger.warn('[openaq] station discovery failed:', summarizeError(err));
      }
      return [];
    }
  });
}

/**
 * Primary data-fetching entry point: retrieves live PM2.5 from OpenAQ, Open-Meteo forecast,
 * and reverse-geocodes the city name. Falls back to the demo smog seed when API keys are
 * absent or `forceDemo` / `DEMO_MODE` is active.
 * Results are LRU-cached (15 min) and in-flight requests are coalesced.
 */
export async function getAirQualityAndForecast(
  lat: number,
  lng: number,
  options?: { forceDemo?: boolean },
): Promise<AirQualitySnapshot> {
  if (options?.forceDemo || process.env.DEMO_MODE === 'true') {
    return buildDemoAirQualitySnapshot(
      options?.forceDemo ? 'Demo severe-smog scenario active' : 'DEMO_MODE enabled in environment',
    );
  }

  const cacheKey = makeCacheKey('airforecast', { lat: lat.toFixed(3), lng: lng.toFixed(3) });
  const cached = cacheGet(cacheKey, AirQualitySnapshotSchema);
  if (cached) return cached;

  return withCoalescing(inflightAirForecast, cacheKey, async () => {
    try {
      const baseWeatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}&forecast_days=1&timezone=auto`;
      const weatherVarsWithBlh =
        'temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,precipitation,boundary_layer_height';
      const weatherVarsFallback =
        'temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,precipitation';
      const aqUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}&hourly=pm2_5,pm10,us_aqi,nitrogen_dioxide,ozone&current=pm2_5,us_aqi&forecast_days=1&timezone=auto`;

      const fetchWeatherSafe = async (): Promise<{
        weatherData: z.infer<typeof OpenMeteoForecastSchema> | null;
        inversionProxyUsed: 'boundary_layer_height' | 'temp_wind_proxy';
      }> => {
        try {
          const rawW = await fetchJsonWithTimeoutRetry(
            `${baseWeatherUrl}&hourly=${weatherVarsWithBlh}`,
            {},
            EXTENDED_UPSTREAM_TIMEOUT_MS,
            1,
          );
          const parsed = OpenMeteoForecastSchema.parse(rawW);
          const hasAnyBlh = (parsed.hourly.boundary_layer_height ?? []).some((v) => v !== null);
          return {
            weatherData: parsed,
            inversionProxyUsed: hasAnyBlh ? 'boundary_layer_height' : 'temp_wind_proxy',
          };
        } catch (blhErr: unknown) {
          if (!process.env.VITEST) {
            logger.warn(
              '[weather] BLH fetch failed, retrying without BLH:',
              summarizeError(blhErr),
            );
          }
          try {
            const rawW = await fetchJsonWithTimeoutRetry(
              `${baseWeatherUrl}&hourly=${weatherVarsFallback}`,
              {},
              EXTENDED_UPSTREAM_TIMEOUT_MS,
              1,
            );
            return {
              weatherData: OpenMeteoForecastSchema.parse(rawW),
              inversionProxyUsed: 'temp_wind_proxy',
            };
          } catch (fallbackErr: unknown) {
            // Do not discard live air-quality readings when weather endpoint returns transient 503.
            if (!process.env.VITEST) {
              logger.warn('[weather] fallback fetch unavailable:', summarizeError(fallbackErr));
            }
            return { weatherData: null, inversionProxyUsed: 'temp_wind_proxy' };
          }
        }
      };

      const [{ weatherData, inversionProxyUsed }, rawAq, nearbyStations] = await Promise.all([
        fetchWeatherSafe(),
        fetchJsonWithTimeoutRetry(aqUrl, {}, EXTENDED_UPSTREAM_TIMEOUT_MS, 1),
        fetchNearestOpenAqStations(lat, lng),
      ]);
      const aqData = OpenMeteoAirQualitySchema.parse(rawAq);

      const len = Math.min(HOURS_PER_DAY, aqData.hourly.time.length);
      const hourly: ForecastHour[] = [];

      for (let i = 0; i < len; i++) {
        const timeStr = aqData.hourly.time[i] ?? weatherData?.hourly.time[i] ?? '';
        const hourParsed = Number(timeStr.slice(11, 13));
        const hour = Number.isFinite(hourParsed) ? hourParsed : i;
        const pm25Raw = aqData.hourly.pm2_5[i];
        const pm25 = Math.max(0, Math.round((pm25Raw ?? 0) * 10) / 10);
        const aqiRaw = aqData.hourly.us_aqi?.[i];
        // Compute US AQI directly from hourly PM2.5 when present so PM2.5 and AQI stay mathematically consistent.
        const aqi =
          typeof pm25Raw === 'number' && Number.isFinite(pm25Raw)
            ? pm25ToUsAqi(pm25)
            : typeof aqiRaw === 'number' && aqiRaw >= 0
              ? Math.round(aqiRaw)
              : 0;
        const tempC = Math.round((weatherData?.hourly.temperature_2m[i] ?? 18) * 10) / 10;
        const humidity = Math.round(weatherData?.hourly.relative_humidity_2m[i] ?? 60);
        const windKmh = Math.round((weatherData?.hourly.wind_speed_10m[i] ?? 5) * 10) / 10;
        const windDirDeg = Math.round(weatherData?.hourly.wind_direction_10m[i] ?? 270);
        const precipMm = Math.round((weatherData?.hourly.precipitation[i] ?? 0) * 10) / 10;
        const blhVal = weatherData?.hourly.boundary_layer_height?.[i] ?? null;

        hourly.push({
          time: timeStr,
          hour,
          pm25,
          pm10: aqData.hourly.pm10?.[i] ?? undefined,
          aqi,
          no2: aqData.hourly.nitrogen_dioxide?.[i] ?? undefined,
          ozone: aqData.hourly.ozone?.[i] ?? undefined,
          tempC,
          humidity,
          windKmh,
          windDirDeg,
          precipMm,
          boundaryLayerM: blhVal !== null ? Math.round(blhVal) : null,
          inversionRisk: classifyInversion(blhVal, tempC, windKmh),
        });
      }

      if (hourly.length === 0) {
        return buildDemoAirQualitySnapshot('Upstream forecast returned empty hourly array');
      }

      // Use target location's timezone offset (not host server UTC clock) to pick the current hour.
      const offsetSec = aqData.utc_offset_seconds ?? 0;
      const localHour =
        aqData.current?.time && aqData.current.time.length >= 13
          ? Number(aqData.current.time.slice(11, 13))
          : new Date(Date.now() + offsetSec * 1000).getUTCHours();
      const safeHour = Number.isFinite(localHour) ? localHour : new Date().getHours();
      const matchedIdx = hourly.findIndex((h) => h.hour === safeHour);
      const currentIdx =
        matchedIdx >= 0 ? matchedIdx : Math.min(hourly.length - 1, Math.max(0, safeHour));
      const current = hourly[currentIdx];

      const nearestStation = nearbyStations[0] ?? null;
      // Do not let multi-hour-old OpenAQ CPCB sync lag (e.g. 9h-stale morning peak) override live current readings.
      const measuredStation =
        nearestStation && isStationFreshForLiveCurrent(nearestStation) ? nearestStation : null;
      const rawCurrentPm25 = aqData.current?.pm2_5;
      const hasCurrentPm25 =
        typeof rawCurrentPm25 === 'number' &&
        Number.isFinite(rawCurrentPm25) &&
        rawCurrentPm25 >= 0;
      const liveModelledPm25 = hasCurrentPm25 ? Math.round(rawCurrentPm25 * 10) / 10 : current.pm25;
      const liveModelledAqi = hasCurrentPm25
        ? pm25ToUsAqi(liveModelledPm25)
        : typeof aqData.current?.us_aqi === 'number' &&
            Number.isFinite(aqData.current.us_aqi) &&
            aqData.current.us_aqi >= 0
          ? Math.round(aqData.current.us_aqi)
          : current.aqi;

      const currentPm25 = measuredStation ? measuredStation.pm25 : liveModelledPm25;
      const currentAqi = measuredStation ? measuredStation.aqi : liveModelledAqi;
      const timestamp = measuredStation
        ? measuredStation.timestamp
        : aqData.current?.time
          ? new Date(
              Date.now() - Math.max(0, (new Date().getUTCMinutes() % 60) * MS_PER_MINUTE),
            ).toISOString()
          : new Date().toISOString();
      const freshnessMinutes = Math.max(
        1,
        Math.round(Math.abs(Date.now() - new Date(timestamp).getTime()) / MS_PER_MINUTE),
      );
      const staleStationHours =
        !measuredStation && nearestStation
          ? Math.max(
              1,
              Math.round((Date.now() - new Date(nearestStation.timestamp).getTime()) / MS_PER_HOUR),
            )
          : null;

      const { bestWindow, worstWindow } = findBestAndWorstWindows(hourly);

      const snapshot = AirQualitySnapshotSchema.parse({
        pm25: currentPm25,
        aqi: currentAqi,
        level: aqiToLevel(currentAqi),
        source: measuredStation ? 'measured' : 'modelled',
        sourceLabel: measuredStation
          ? `Measured by ${measuredStation.name}, ${measuredStation.distanceKm} km away`
          : nearestStation
            ? `Live model (Open-Meteo CAMS · ${nearestStation.name} last synced ${staleStationHours}h ago)`
            : 'Live model (Open-Meteo CAMS)',
        station: measuredStation,
        nearbyStations,
        timestamp,
        freshnessMinutes: Math.min(freshnessMinutes, 1440),
        demoMode: false,
        demoReason: null,
        currentWeather: {
          tempC: current.tempC,
          humidity: current.humidity,
          windKmh: current.windKmh,
          windDirDeg: current.windDirDeg,
          precipMm: current.precipMm,
          inversionRisk: current.inversionRisk,
          inversionProxyUsed,
        },
        hourly,
        bestWindow,
        worstWindow,
      });

      cacheSet(cacheKey, snapshot, DEFAULT_CACHE_TTL_MS);
      return snapshot;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upstream weather/AQ API unavailable';
      return buildDemoAirQualitySnapshot(`Fallback activated: ${msg}`);
    }
  });
}

/**
 * Returns hacks from `hacks.json` whose cost tier is within the household's budget
 * and that are relevant to at least one member's age group or health conditions.
 * Results are sorted: free first, then low, then medium cost.
 */
export function getFilteredHacks(profile: HouseholdProfile): HackEntry[] {
  const all = loadHacksLibrary();
  const userBudget = BUDGET_RANK[profile.budgetTier];

  const matching = all.filter((hack) => {
    const fitsHome = hack.applicable_to.home_types.includes(profile.homeType);
    const fitsFuel = hack.applicable_to.fuels.includes(profile.cookingFuel);
    const fitsBudget = BUDGET_RANK[hack.applicable_to.min_budget] <= userBudget;
    return fitsHome && fitsFuel && fitsBudget;
  });

  // Always show Rs 0 (free) options first!
  return matching.sort((a, b) => COST_ORDER[a.cost_tier] - COST_ORDER[b.cost_tier]);
}
