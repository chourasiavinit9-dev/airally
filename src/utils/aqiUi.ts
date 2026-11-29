import type { AqiLevel, AqiStandard } from '../../lib/types.ts';
export type { AqiStandard };
import {
  aqiToLevel,
  indiaAqiCategoryLabel,
  indiaAqiToLevel,
  pm25ToIndiaAqi,
} from '../lib/impactEngine.ts';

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

export interface LevelVisual {
  label: string;
  shortLabel: string;
  hex: string;
  textClass: string;
  borderClass: string;
  softBgClass: string;
  isSevere: boolean;
}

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

export function pm25ColorHex(pm25: number): string {
  if (pm25 <= 15) return '#22C55E';
  if (pm25 <= 35) return '#84CC16';
  if (pm25 <= 55) return '#F59E0B';
  if (pm25 <= 125) return '#F97316';
  if (pm25 <= 225) return '#EF4444';
  return '#DC2626';
}

export function degToCardinal(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

export function formatHourShort(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  if (h === 0) return '12a';
  if (h < 12) return `${h}a`;
  if (h === 12) return '12p';
  return `${h - 12}p`;
}

export function formatHourFull(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:00 ${suffix}`;
}
