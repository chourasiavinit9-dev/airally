/**
 * Shared household profile and 24-hour forecast fixtures for Vitest unit and UI suites.
 * Every builder supports explicit overrides so individual suites preserve exact baseline test values.
 */
import { pm25ToUsAqi } from '../../lib/exposure.ts';
import type { ForecastHour, HouseholdMember, HouseholdProfile } from '../../lib/types.client.ts';

/** Default adult member fixture matching Zod validation schemas. */
export const DEFAULT_TEST_MEMBER: HouseholdMember = {
  id: 'm1',
  label: 'Parent',
  ageGroup: 'adult',
  conditions: ['none'],
};

/** Returns an Asansol test `HouseholdProfile` with optional field overrides. */
export function createTestProfile(overrides: Partial<HouseholdProfile> = {}): HouseholdProfile {
  return {
    city: 'Asansol',
    pincode: '713301',
    lat: 23.6889,
    lng: 86.9661,
    members: [
      { id: 'm1', label: 'Aarav', ageGroup: 'child', conditions: ['asthma'] },
      { id: 'm2', label: 'Parent', ageGroup: 'adult', conditions: ['none'] },
    ],
    homeType: 'apartment',
    windows: 'leaky',
    cookingFuel: 'lpg',
    commuteMode: 'two_wheeler',
    schoolRunHour: 8,
    outdoorWork: false,
    budgetTier: '500',
    language: 'en',
    hasPurifier: false,
    usesIncenseOrCoil: true,
    ...overrides,
  };
}

/** Builds a synthetic hourly forecast array from a PM2.5 curve and optional per-hour overrides. */
export function createTestForecastHourly(
  pm25ByHour: (hour: number) => number,
  options: {
    hours?: number;
    datePrefix?: string;
    extendHour?: (hour: number, pm25: number) => Partial<ForecastHour>;
  } = {},
): ForecastHour[] {
  const { hours = 24, datePrefix = '2026-11-27', extendHour } = options;
  return Array.from({ length: hours }, (_, hour) => {
    const pm25 = pm25ByHour(hour);
    const base: ForecastHour = {
      time: `${datePrefix}T${String(hour).padStart(2, '0')}:00`,
      hour,
      pm25,
      aqi: pm25ToUsAqi(pm25),
      tempC: hour >= 12 && hour <= 15 ? 22 : 13,
      humidity: 72,
      windKmh: hour >= 12 && hour <= 15 ? 9 : 3,
      windDirDeg: 290,
      precipMm: 0,
      boundaryLayerM: hour >= 12 && hour <= 15 ? 850 : 220,
      inversionRisk: hour >= 12 && hour <= 15 ? 'low' : 'high',
    };
    return extendHour ? { ...base, ...extendHour(hour, pm25) } : base;
  });
}
