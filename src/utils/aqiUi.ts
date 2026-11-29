/**
 * UI-oriented AQI formatting helpers converting PM2.5 / US AQI readings into display labels,
 * accessible status hex colours, non-colour severity codes, and wind cardinal bearings.
 */
import type { AqiLevel, AqiStandard } from '../../lib/types.ts';
export type { AqiStandard };
import {
  aqiToLevel,
  indiaAqiCategoryLabel,
  indiaAqiToLevel,
  pm25ToIndiaAqi,
} from '../lib/impactEngine.ts';

/** Formatted primary and cross-referenced AQI numbers and labels for UI badges. */
export interface AqiDisplayInfo {
  standard: AqiStandard;
  value: number;
  label: string;
  altValue: number;
  altLabel: string;
  level: AqiLevel;
  categoryLabel: string;
}

/**
 * Convert a live/forecast reading into either India CPCB NAQI or US EPA AQI
 * along with its cross-reference value and category label.
 */
export function resolveAqiDisplay(
  pm25: number,
  usAqi: number,
  standard: AqiStandard = 'india',
): AqiDisplayInfo {
  const indiaVal = pm25ToIndiaAqi(pm25);
  const roundedUs = Math.round(usAqi);
  if (standard === 'india') {
    return {
      standard: 'india',
      value: indiaVal,
      label: 'India AQI',
      altValue: roundedUs,
      altLabel: 'US AQI',
      level: indiaAqiToLevel(indiaVal),
      categoryLabel: indiaAqiCategoryLabel(indiaVal),
    };
  }
  const level = aqiToLevel(roundedUs);
  return {
    standard: 'us',
    value: roundedUs,
    label: 'US AQI',
    altValue: indiaVal,
    altLabel: 'India AQI',
    level,
    categoryLabel: AQI_LEVEL_VISUALS[level].label,
  };
}

/** Semantic colour, text, border, and severity styling metadata per `AqiLevel`. */
export interface LevelVisual {
  label: string;
  shortLabel: string;
  hex: string;
  textClass: string;
  borderClass: string;
  softBgClass: string;
  isSevere: boolean;
}

/** Lookup table mapping each `AqiLevel` to Tailwind CSS classes and hex colour tokens. */
export const AQI_LEVEL_VISUALS: Readonly<Record<AqiLevel, LevelVisual>> = {
  good: {
    label: 'Good',
    shortLabel: 'Safe',
    hex: '#22C55E',
    textClass: 'text-emerald-600 dark:text-emerald-400',
    borderClass: 'border-emerald-500/40',
    softBgClass: 'bg-emerald-500/12',
    isSevere: false,
  },
  moderate: {
    label: 'Moderate',
    shortLabel: 'Moderate',
    hex: '#EAB308',
    textClass: 'text-amber-600 dark:text-amber-400',
    borderClass: 'border-amber-500/40',
    softBgClass: 'bg-amber-500/12',
    isSevere: false,
  },
  sensitive: {
    label: 'Sensitive Groups',
    shortLabel: 'Caution',
    hex: '#F59E0B',
    textClass: 'text-amber-600 dark:text-amber-400',
    borderClass: 'border-amber-500/50',
    softBgClass: 'bg-amber-500/15',
    isSevere: false,
  },
  unhealthy: {
    label: 'Unhealthy',
    shortLabel: 'Unhealthy',
    hex: '#F97316',
    textClass: 'text-orange-600 dark:text-orange-400',
    borderClass: 'border-orange-500/50',
    softBgClass: 'bg-orange-500/15',
    isSevere: true,
  },
  very_unhealthy: {
    label: 'Very Unhealthy',
    shortLabel: 'Very Poor',
    hex: '#EF4444',
    textClass: 'text-red-600 dark:text-red-400',
    borderClass: 'border-red-500/50',
    softBgClass: 'bg-red-500/15',
    isSevere: true,
  },
  hazardous: {
    label: 'Hazardous',
    shortLabel: 'Severe',
    hex: '#DC2626',
    textClass: 'text-red-600 dark:text-red-400',
    borderClass: 'border-red-500/60',
    softBgClass: 'bg-red-500/18',
    isSevere: true,
  },
};

export { formatHourFull, formatHourShort } from '../../lib/timeFormat.ts';

const PM25_COLOR_BANDS: ReadonlyArray<readonly [number, string]> = [
  [15, '#22C55E'],
  [35, '#84CC16'],
  [55, '#F59E0B'],
  [125, '#F97316'],
  [225, '#EF4444'],
] as const;

const PM25_SEVERITY_CODES: ReadonlyArray<readonly [number, 'LOW' | 'MOD' | 'HIGH']> = [
  [15, 'LOW'],
  [55, 'MOD'],
  [150, 'HIGH'],
] as const;

/** Maps a PM2.5 reading (µg/m³) onto a colour-blind-safe semantic status hex colour. */
export function pm25ColorHex(pm25: number): string {
  for (const [upperBound, hex] of PM25_COLOR_BANDS) {
    if (pm25 <= upperBound) return hex;
  }
  return '#DC2626';
}

/** Maps a PM2.5 reading (µg/m³) onto a concise non-colour text severity code. */
export function pm25SeverityCode(pm25: number): 'LOW' | 'MOD' | 'HIGH' | 'SEV' {
  for (const [upperBound, code] of PM25_SEVERITY_CODES) {
    if (pm25 <= upperBound) return code;
  }
  return 'SEV';
}

/** Converts an azimuth bearing (`0..360` degrees) to an 8-point compass label (`N`, `NE`, ...). */
export function degToCardinal(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}
