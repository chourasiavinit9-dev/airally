/**
 * Pure Open-Meteo hourly array mappers, inversion classification, and 3-hour
 * best/worst ventilation window helpers shared across `airSnapshot.ts`.
 */
import { z } from 'zod';
import { HOURS_PER_DAY } from '../constants.ts';
import { pm25ToUsAqi } from '../exposure.ts';
import type { ForecastHour } from '../types.ts';

/** Zod schema validating Open-Meteo weather forecast hourly series. */
export const OpenMeteoForecastSchema = z.object({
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

/** Zod schema validating Open-Meteo air-quality hourly + current series. */
export const OpenMeteoAirQualitySchema = z.object({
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

/** Typed Open-Meteo weather response payload. */
export type WeatherData = z.infer<typeof OpenMeteoForecastSchema>;
/** Typed Open-Meteo air-quality response payload. */
export type AqData = z.infer<typeof OpenMeteoAirQualitySchema>;

/** Classifies boundary-layer inversion trapping risk using BLH when available, else temp/wind proxy. */
export function classifyInversion(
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

/** Identifies the cleanest daytime 3-hour window and highest-PM2.5 3-hour smog peak. */
export function findBestAndWorstWindows(hourly: ForecastHour[]) {
  if (hourly.length === 0) {
    return {
      bestWindow: { startHour: 13, endHour: 15, avgPm25: 0 },
      worstWindow: { startHour: 6, endHour: 8, avgPm25: 0 },
    };
  }

  let bestStart = 13;
  let bestAvg = Infinity;
  let worstStart = 6;
  let worstAvg = -1;

  const span = Math.min(3, hourly.length);
  for (let i = 0; i <= hourly.length - span; i++) {
    const slice = hourly.slice(i, i + span);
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
    const minHour = hourly.reduce((a, b) => (b.pm25 < a.pm25 ? b : a), hourly[0]);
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

function roundTenth(val: number | null | undefined, fallback: number): number {
  return Math.round((val ?? fallback) * 10) / 10;
}

function resolveHourAqi(
  pm25Raw: number | null | undefined,
  pm25: number,
  aqiRaw?: number | null,
): number {
  if (typeof pm25Raw === 'number' && Number.isFinite(pm25Raw)) {
    return pm25ToUsAqi(pm25);
  }
  return typeof aqiRaw === 'number' && aqiRaw >= 0 ? Math.round(aqiRaw) : 0;
}

function mapWeatherFields(wh: WeatherData['hourly'] | undefined, idx: number) {
  const tempC = roundTenth(wh?.temperature_2m[idx], 18);
  const humidity = Math.round(wh?.relative_humidity_2m[idx] ?? 60);
  const windKmh = roundTenth(wh?.wind_speed_10m[idx], 5);
  const windDirDeg = Math.round(wh?.wind_direction_10m[idx] ?? 270);
  const precipMm = roundTenth(wh?.precipitation[idx], 0);
  const blhRaw = wh?.boundary_layer_height?.[idx] ?? null;
  const boundaryLayerM = blhRaw !== null ? Math.round(blhRaw) : null;
  return {
    tempC,
    humidity,
    windKmh,
    windDirDeg,
    precipMm,
    boundaryLayerM,
    inversionRisk: classifyInversion(blhRaw, tempC, windKmh),
  };
}

function mapPollutantFields(ah: AqData['hourly'], idx: number) {
  const pm25Raw = ah.pm2_5[idx];
  const pm25 = Math.max(0, Math.round((pm25Raw ?? 0) * 10) / 10);
  return {
    pm25,
    pm10: ah.pm10?.[idx] ?? undefined,
    aqi: resolveHourAqi(pm25Raw, pm25, ah.us_aqi?.[idx]),
    no2: ah.nitrogen_dioxide?.[idx] ?? undefined,
    ozone: ah.ozone?.[idx] ?? undefined,
  };
}

function mapSingleForecastHour(
  aqData: AqData,
  weatherData: WeatherData | null,
  idx: number,
): ForecastHour {
  const ah = aqData.hourly;
  const wh = weatherData?.hourly;
  const timeStr = ah.time[idx] ?? wh?.time[idx] ?? '';
  const hourParsed = Number(timeStr.slice(11, 13));
  const hour = Number.isFinite(hourParsed) ? hourParsed : idx;

  return {
    time: timeStr,
    hour,
    ...mapPollutantFields(ah, idx),
    ...mapWeatherFields(wh, idx),
  };
}

/** Normalizes paired Open-Meteo AQ and weather hourly arrays into bounded 24-hour `ForecastHour` items. */
export function buildForecastHours(
  aqData: AqData,
  weatherData: WeatherData | null,
): ForecastHour[] {
  const len = Math.min(HOURS_PER_DAY, aqData.hourly.time.length);
  const hourly: ForecastHour[] = [];
  for (let i = 0; i < len; i++) {
    hourly.push(mapSingleForecastHour(aqData, weatherData, i));
  }
  return hourly;
}
