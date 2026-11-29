import { describe, expect, it } from 'vitest';
import {
  ASSUMPTION_ROWS,
  CIGARETTE_EQUIVALENT_UGM3H,
  COMMUNITY_ACTION_FACTORS,
  WHO_24H_PM25_GUIDELINE,
} from '../src/lib/assumptions.ts';
import {
  calculateExposureReceipt,
  computeCigaretteEquivalentAid,
  computeDualLedger,
  pm25ToUsAqi,
} from '../src/lib/impactEngine.ts';
import type { ForecastHour, HouseholdProfile } from '../lib/types.ts';

const SAMPLE_PROFILE: HouseholdProfile = {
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
};

function makeSmogSeries(pm25Peak = 240, pm25Midday = 120): ForecastHour[] {
  return Array.from({ length: 24 }, (_, hour) => {
    const pm25 = hour >= 12 && hour <= 15 ? pm25Midday : pm25Peak;
    return {
      time: `2026-11-27T${String(hour).padStart(2, '0')}:00`,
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
  });
}

describe('src/lib/assumptions.ts schema & honesty', () => {
  it('stores WHO 2021 24h PM2.5 guideline as verified=true at 15 ug/m3', () => {
    expect(WHO_24H_PM25_GUIDELINE.low).toBe(15);
    expect(WHO_24H_PM25_GUIDELINE.mid).toBe(15);
    expect(WHO_24H_PM25_GUIDELINE.high).toBe(15);
    expect(WHO_24H_PM25_GUIDELINE.verified).toBe(true);
    expect(WHO_24H_PM25_GUIDELINE.source).toContain('WHO');
  });

  it('marks cigarette equivalent communication aid as verified=false (illustrative)', () => {
    expect(CIGARETTE_EQUIVALENT_UGM3H.mid).toBe(528);
    expect(CIGARETTE_EQUIVALENT_UGM3H.verified).toBe(false);
  });

  it('every displayed assumption row contains low, mid, high, source, and boolean verified', () => {
    expect(ASSUMPTION_ROWS.length).toBeGreaterThanOrEqual(8);
    for (const row of ASSUMPTION_ROWS) {
      expect(typeof row.low).toBe('number');
      expect(typeof row.mid).toBe('number');
      expect(typeof row.high).toBe('number');
      expect(row.source.length).toBeGreaterThan(10);
      expect(typeof row.verified).toBe('boolean');
    }
  });
});

describe('src/lib/impactEngine.ts exposure & community ledger', () => {
  it('computes headline exposure avoided in ug/m3-hours as a monotonic low <= mid <= high range', () => {
    const receipt = calculateExposureReceipt(SAMPLE_PROFILE, makeSmogSeries());
    expect(receipt.hoursAnalyzed).toBe(24);
    expect(receipt.avoidedDoseUgm3h.low).toBeGreaterThan(0);
    expect(receipt.avoidedDoseUgm3h.low).toBeLessThanOrEqual(receipt.avoidedDoseUgm3h.mid);
    expect(receipt.avoidedDoseUgm3h.mid).toBeLessThanOrEqual(receipt.avoidedDoseUgm3h.high);
    expect(receipt.whoGuideline24hUgm3).toBe(15);
  });

  it('computes secondary cigarette equivalent rough communication aid from ug/m3-hours', () => {
    const aid = computeCigaretteEquivalentAid({ low: 528, mid: 1056, high: 1584 });
    expect(aid.verified).toBe(false);
    expect(aid.formulaText).toContain('528');
    expect(aid.cigarettesAvoided.mid).toBeCloseTo(2.0, 1);
    expect(aid.cigarettesAvoided.low).toBeLessThanOrEqual(aid.cigarettesAvoided.mid);
    expect(aid.cigarettesAvoided.mid).toBeLessThanOrEqual(aid.cigarettesAvoided.high);
  });

  it('computes both community grams PM2.5 and kg CO2 from per-action factors x pledge counts', () => {
    const receipt = calculateExposureReceipt(SAMPLE_PROFILE, makeSmogSeries());
    const ledger = computeDualLedger({
      receipt,
      completedActionCount: 3,
      totalPlanActions: 5,
      communityActions: [
        { actionKey: 'no_waste_burning', count: 10 },
        { actionKey: 'transit_over_twowheeler', count: 20 },
      ],
      neighboursCount: 50,
      days: 30,
    });

    const expectedPmMid =
      10 * COMMUNITY_ACTION_FACTORS.no_waste_burning.pm25GramsPerDay.mid +
      20 * COMMUNITY_ACTION_FACTORS.transit_over_twowheeler.pm25GramsPerDay.mid;
    const expectedCo2Mid =
      10 * COMMUNITY_ACTION_FACTORS.no_waste_burning.co2KgPerDay.mid +
      20 * COMMUNITY_ACTION_FACTORS.transit_over_twowheeler.co2KgPerDay.mid;

    expect(ledger.communityDailyGrams.mid).toBeCloseTo(expectedPmMid, 2);
    expect(ledger.communityDailyCo2Kg.mid).toBeCloseTo(expectedCo2Mid, 2);

    expect(ledger.communityDailyGrams.low).toBeLessThan(ledger.communityDailyGrams.mid);
    expect(ledger.communityDailyGrams.mid).toBeLessThan(ledger.communityDailyGrams.high);
    expect(ledger.communityDailyCo2Kg.low).toBeLessThan(ledger.communityDailyCo2Kg.mid);
    expect(ledger.communityDailyCo2Kg.mid).toBeLessThan(ledger.communityDailyCo2Kg.high);

    expect(ledger.communityScaled30DaysKg.low).toBeLessThan(ledger.communityScaled30DaysKg.high);
    expect(ledger.communityScaled30DaysCo2Kg.low).toBeLessThan(
      ledger.communityScaled30DaysCo2Kg.high,
    );
  });

  it('returns zero realized personal savings when 0 actions are completed', () => {
    const receipt = calculateExposureReceipt(SAMPLE_PROFILE, makeSmogSeries());
    const ledger = computeDualLedger({
      receipt,
      completedActionCount: 0,
      totalPlanActions: 5,
      communityActions: [{ actionKey: 'no_waste_burning', count: 5 }],
      neighboursCount: 10,
      days: 30,
    });
    expect(ledger.personal.avoidedDoseUgm3h.mid).toBe(0);
    expect(ledger.personal.cigaretteAid.cigarettesAvoided.mid).toBe(0);
  });
});
