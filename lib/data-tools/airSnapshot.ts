/**
 * Live and demo `AirQualitySnapshot` orchestrator combining Open-Meteo AQ/weather
 * forecasts, OpenAQ v3 ground-station freshness overrides, and deterministic best/worst window analysis.
 */
import {
  DEFAULT_CACHE_TTL_MS,
  EXTENDED_UPSTREAM_TIMEOUT_MS,
  MS_PER_HOUR,
  MS_PER_MINUTE,
} from '../constants.ts';
import { aqiToLevel, pm25ToUsAqi } from '../exposure.ts';
import {
  AirQualitySnapshotSchema,
  type AirQualitySnapshot,
  type ForecastHour,
  type StationReading,
} from '../types.ts';
import { loadDemoSmogSeed } from './demoSeeds.ts';
import {
  buildForecastHours,
  findBestAndWorstWindows,
  OpenMeteoAirQualitySchema,
  OpenMeteoForecastSchema,
  type AqData,
  type WeatherData,
} from './forecastUtils.ts';
import {
  cacheGet,
  cacheSet,
  fetchJsonWithTimeoutRetry,
  logDataWarning,
  makeCacheKey,
  withCoalescing,
} from './shared.ts';
import { fetchNearestOpenAqStations, isStationFreshForLiveCurrent } from './stations.ts';

type InversionProxy = 'boundary_layer_height' | 'temp_wind_proxy';

const inflightAirForecast = new Map<string, Promise<AirQualitySnapshot>>();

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

async function fetchWeatherSafe(
  baseWeatherUrl: string,
): Promise<{ weatherData: WeatherData | null; inversionProxyUsed: InversionProxy }> {
  const weatherVarsWithBlh =
    'temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,precipitation,boundary_layer_height';
  const weatherVarsFallback =
    'temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,precipitation';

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
    logDataWarning('[weather] BLH fetch failed, retrying without BLH:', blhErr);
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
      logDataWarning('[weather] fallback fetch unavailable:', fallbackErr);
      return { weatherData: null, inversionProxyUsed: 'temp_wind_proxy' };
    }
  }
}

function pickCurrentHourEntry(aqData: AqData, hourly: ForecastHour[]): ForecastHour {
  // Use target location's timezone offset (not host server UTC clock) to pick the current hour.
  const offsetSec = aqData.utc_offset_seconds ?? 0;
  const currentTime = aqData.current?.time;
  const localHour =
    currentTime && currentTime.length >= 13
      ? Number(currentTime.slice(11, 13))
      : new Date(Date.now() + offsetSec * 1000).getUTCHours();
  const safeHour = Number.isFinite(localHour) ? localHour : new Date().getHours();
  const matchedIdx = hourly.findIndex((h) => h.hour === safeHour);
  const currentIdx =
    matchedIdx >= 0 ? matchedIdx : Math.min(hourly.length - 1, Math.max(0, safeHour));
  return hourly[currentIdx];
}

function resolveModelledReadings(aqData: AqData, current: ForecastHour) {
  const rawCurrentPm25 = aqData.current?.pm2_5;
  const hasCurrentPm25 =
    typeof rawCurrentPm25 === 'number' && Number.isFinite(rawCurrentPm25) && rawCurrentPm25 >= 0;
  const pm25 = hasCurrentPm25 ? Math.round(rawCurrentPm25 * 10) / 10 : current.pm25;
  const rawAqi = aqData.current?.us_aqi;
  const hasCurrentAqi = typeof rawAqi === 'number' && Number.isFinite(rawAqi) && rawAqi >= 0;
  const aqi = hasCurrentPm25 ? pm25ToUsAqi(pm25) : hasCurrentAqi ? Math.round(rawAqi) : current.aqi;
  return { pm25, aqi };
}

function resolveSnapshotTimestamp(aqData: AqData, measuredStation: StationReading | null): string {
  if (measuredStation) return measuredStation.timestamp;
  if (aqData.current?.time) {
    return new Date(
      Date.now() - Math.max(0, (new Date().getUTCMinutes() % 60) * MS_PER_MINUTE),
    ).toISOString();
  }
  return new Date().toISOString();
}

function buildSourceLabel(
  measuredStation: StationReading | null,
  nearestStation: StationReading | null,
): string {
  if (measuredStation) {
    return `Measured by ${measuredStation.name}, ${measuredStation.distanceKm} km away`;
  }
  if (!nearestStation) {
    return 'Live model (Open-Meteo CAMS)';
  }
  const staleHours = Math.max(
    1,
    Math.round((Date.now() - new Date(nearestStation.timestamp).getTime()) / MS_PER_HOUR),
  );
  return `Live model (Open-Meteo CAMS · ${nearestStation.name} last synced ${staleHours}h ago)`;
}

function assembleLiveSnapshot(
  aqData: AqData,
  hourly: ForecastHour[],
  nearbyStations: StationReading[],
  inversionProxyUsed: InversionProxy,
): AirQualitySnapshot {
  const current = pickCurrentHourEntry(aqData, hourly);
  const nearestStation = nearbyStations[0] ?? null;
  // Do not let multi-hour-old OpenAQ CPCB sync lag (e.g. 9h-stale morning peak) override live current readings.
  const measuredStation =
    nearestStation && isStationFreshForLiveCurrent(nearestStation) ? nearestStation : null;
  const modelled = resolveModelledReadings(aqData, current);
  const currentPm25 = measuredStation ? measuredStation.pm25 : modelled.pm25;
  const currentAqi = measuredStation ? measuredStation.aqi : modelled.aqi;
  const timestamp = resolveSnapshotTimestamp(aqData, measuredStation);
  const freshnessMinutes = Math.max(
    1,
    Math.round(Math.abs(Date.now() - new Date(timestamp).getTime()) / MS_PER_MINUTE),
  );
  const { bestWindow, worstWindow } = findBestAndWorstWindows(hourly);

  return AirQualitySnapshotSchema.parse({
    pm25: currentPm25,
    aqi: currentAqi,
    level: aqiToLevel(currentAqi),
    source: measuredStation ? 'measured' : 'modelled',
    sourceLabel: buildSourceLabel(measuredStation, nearestStation),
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
}

/**
 * Primary data-fetching entry point: retrieves live PM2.5 from OpenAQ, Open-Meteo forecast,
 * and weather meteorology. Falls back to the demo smog seed when API keys are
 * absent or `forceDemo` / `DEMO_MODE` is active.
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
      const aqUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}&hourly=pm2_5,pm10,us_aqi,nitrogen_dioxide,ozone&current=pm2_5,us_aqi&forecast_days=1&timezone=auto`;

      const [{ weatherData, inversionProxyUsed }, rawAq, nearbyStations] = await Promise.all([
        fetchWeatherSafe(baseWeatherUrl),
        fetchJsonWithTimeoutRetry(aqUrl, {}, EXTENDED_UPSTREAM_TIMEOUT_MS, 1),
        fetchNearestOpenAqStations(lat, lng),
      ]);
      const aqData = OpenMeteoAirQualitySchema.parse(rawAq);
      const hourly = buildForecastHours(aqData, weatherData);

      if (hourly.length === 0) {
        return buildDemoAirQualitySnapshot('Upstream forecast returned empty hourly array');
      }

      const snapshot = assembleLiveSnapshot(aqData, hourly, nearbyStations, inversionProxyUsed);
      cacheSet(cacheKey, snapshot, DEFAULT_CACHE_TTL_MS);
      return snapshot;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upstream weather/AQ API unavailable';
      return buildDemoAirQualitySnapshot(`Fallback activated: ${msg}`);
    }
  });
}
