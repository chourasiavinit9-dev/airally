import { describe, expect, it } from 'vitest';
import {
  aqiToLevel,
  buildBaselineSchedule,
  calculateExposureReceipt,
  pm25ToUsAqi,
} from '../lib/exposure.ts';
import type { ForecastHour, HouseholdProfile } from '../lib/types.ts';

const baseProfile: HouseholdProfile = {
  city: 'Asansol',
  pincode: '713301',
  lat: 23.6889,
  lng: 86.9661,
  members: [
    { id: 'm1', label: 'Child', ageGroup: 'child', conditions: ['asthma'] },
    { id: 'm2', label: 'Parent', ageGroup: 'adult', conditions: ['none'] },
  ],
  homeType: 'apartment',
  windows: 'leaky',
  cookingFuel: 'lpg',
  commuteMode: 'two_wheeler',
  schoolRunHour: 7,
  outdoorWork: false,
  budgetTier: '500',
  language: 'en',
  hasPurifier: false,
  usesIncenseOrCoil: true,
};

function makeHourly(pm25Fn: (hour: number) => number, hours = 24): ForecastHour[] {
  return Array.from({ length: hours }, (_, hour) => {
    const pm25 = pm25Fn(hour);
    return {
      time: `2026-11-26T${String(hour).padStart(2, '0')}:00`,
      hour,
      pm25,
      aqi: pm25ToUsAqi(pm25),
      tempC: hour < 9 ? 11 : 22,
      humidity: 70,
      windKmh: hour >= 12 && hour <= 15 ? 11 : 3,
      windDirDeg: 300,
      precipMm: 0,
      boundaryLayerM: hour >= 12 && hour <= 15 ? 1100 : 150,
      inversionRisk: hour >= 12 && hour <= 15 ? 'low' : 'high',
    };
  });
}

describe('exposure.ts deterministic exposure engine', () => {
  it('computes valid baseline vs plan reduction ranges and WHO 2021 15 ug/m3 multiples', () => {
    const series = makeHourly((h) => (h >= 12 && h <= 15 ? 110 : 270));
    const receipt = calculateExposureReceipt(baseProfile, series);

    expect(receipt.hoursAnalyzed).toBe(24);
    expect(receipt.whoGuideline24hUgm3).toBe(15);
    expect(receipt.baselineDailyDoseUgm3h).toBeGreaterThan(0);
    expect(receipt.percentReduction.low).toBeGreaterThan(0);
    expect(receipt.percentReduction.low).toBeLessThanOrEqual(receipt.percentReduction.mid);
    expect(receipt.percentReduction.mid).toBeLessThanOrEqual(receipt.percentReduction.high);
    expect(receipt.plannedDailyDoseUgm3h.low).toBeLessThanOrEqual(
      receipt.plannedDailyDoseUgm3h.mid,
    );
    expect(receipt.plannedDailyDoseUgm3h.mid).toBeLessThanOrEqual(
      receipt.plannedDailyDoseUgm3h.high,
    );
    expect(receipt.plannedDailyDoseUgm3h.high).toBeLessThanOrEqual(receipt.baselineDailyDoseUgm3h);
    expect(receipt.whoMultipleBaseline).toBeGreaterThan(10);
  });

  it('handles edge case: zero outdoor time across all 24 hours', () => {
    const series = makeHourly(() => 240);
    const indoorOnlySchedule = buildBaselineSchedule(baseProfile).map((slot) => ({
      ...slot,
      minutesOutdoors: 0,
    }));

    const receipt = calculateExposureReceipt(baseProfile, series, indoorOnlySchedule);
    expect(receipt.hoursAnalyzed).toBe(24);
    expect(Number.isFinite(receipt.baselineDailyDoseUgm3h)).toBe(true);
    expect(receipt.baselineDailyDoseUgm3h).toBeGreaterThan(0);
    expect(receipt.percentReduction.mid).toBeGreaterThan(10);
    expect(receipt.avoidedDoseUgm3h.low).toBeGreaterThanOrEqual(0);
  });

  it('handles edge case: missing hours and empty hourly series gracefully', () => {
    const partialSeries = makeHourly(() => 180, 10);
    const partialReceipt = calculateExposureReceipt(baseProfile, partialSeries);
    expect(partialReceipt.hoursAnalyzed).toBe(10);
    expect(partialReceipt.baselineDailyDoseUgm3h).toBeGreaterThan(0);

    const emptyReceipt = calculateExposureReceipt(baseProfile, []);
    expect(emptyReceipt.hoursAnalyzed).toBe(0);
    expect(emptyReceipt.baselineDailyDoseUgm3h).toBe(0);
    expect(emptyReceipt.percentReduction.mid).toBe(0);
  });

  it('handles edge case: extreme PM2.5 (> 500 ug/m3) without overflow or NaN', () => {
    const extremeSeries = makeHourly(() => 780);
    const receipt = calculateExposureReceipt(baseProfile, extremeSeries);

    expect(Number.isFinite(receipt.baselineDailyDoseUgm3h)).toBe(true);
    expect(Number.isFinite(receipt.plannedAvg24hPm25.mid)).toBe(true);
    expect(receipt.whoMultipleBaseline).toBeGreaterThan(35);
    expect(receipt.percentReduction.high).toBeLessThan(100);
    expect(pm25ToUsAqi(780)).toBeGreaterThan(500);
    expect(aqiToLevel(pm25ToUsAqi(780))).toBe('hazardous');
  });
});
