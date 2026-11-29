/**
 * Permanent differential regression suite against baseline commit `e18f73e` covering:
 *   1. `impactEngine`: full 2,304-case grid across cookingFuel × homeType × windows × budgetTier
 *      × outdoorWork × hasPurifier × PM2.5 regimes (zero hours, invalid hours, 0..1200 µg/m³),
 *      verifying exposure receipts, budget dot breakdowns, cigarette equivalents, and dual ledger totals.
 *   2. `habits`: HabitAxisSchema / HabitDayEntrySchema / HabitLogSchema validation accept/reject cases,
 *      missing-axis `0` defaulting, `computeHabitSummary` streaks/heatmap/radar scores, and `upsertTodayHabitEntry`.
 */
import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { ForecastHour, HouseholdProfile } from '../lib/types.client.ts';
import {
  computeHabitSummary,
  HabitAxisSchema,
  HabitDayEntrySchema,
  HabitLogSchema,
  upsertTodayHabitEntry,
} from '../src/lib/habits.ts';
import {
  calculateExposureBudgetBreakdown,
  calculateExposureReceipt,
  computeCigaretteEquivalentAid,
  computeDualLedger,
} from '../src/lib/impactEngine.ts';

function makeForecastHour(hour: number, pm25: number): ForecastHour {
  return {
    time: `2026-11-29T${String(Math.max(0, Math.min(23, hour))).padStart(2, '0')}:00`,
    hour,
    pm25,
    aqi: 0,
    tempC: 22,
    humidity: 55,
    windKmh: 8,
    windDirDeg: 180,
    precipMm: 0,
    boundaryLayerM: 400,
    inversionRisk: 'moderate',
  };
}

function makeHourly(basePm: number): ForecastHour[] {
  return Array.from({ length: 24 }, (_, h) =>
    makeForecastHour(
      h,
      Math.round(Math.max(0, basePm * (0.7 + 0.5 * Math.sin((h / 24) * Math.PI * 2))) * 10) / 10,
    ),
  );
}

const COOKING_FUELS: HouseholdProfile['cookingFuel'][] = [
  'lpg',
  'induction',
  'biomass',
  'kerosene',
];
const HOME_TYPES: HouseholdProfile['homeType'][] = ['apartment', 'house', 'kutcha'];
const WINDOW_STATES: HouseholdProfile['windows'][] = ['sealed', 'leaky'];
const BUDGET_TIERS: HouseholdProfile['budgetTier'][] = ['0', '500', '5000'];
const COMMUTE_MODES: HouseholdProfile['commuteMode'][] = [
  'walk',
  'bike',
  'bus',
  'car',
  'two_wheeler',
];
const PM25_SERIES_BASES = [0, 15, 60, 274.5, 500, 1200];

const HOUR_SETS: ForecastHour[][] = [
  [],
  [makeForecastHour(8, -5), makeForecastHour(99, 100)],
  ...PM25_SERIES_BASES.map((pm) => makeHourly(pm)),
];

describe('Differential parity vs baseline e18f73e — impactEngine & habits', () => {
  it('matches e18f73e SHA-256 digest and range invariants over all 2,304 impactEngine grid combinations', () => {
    const hasher = crypto.createHash('sha256');
    let count = 0;

    for (const cookingFuel of COOKING_FUELS) {
      for (const homeType of HOME_TYPES) {
        for (const windows of WINDOW_STATES) {
          for (const budgetTier of BUDGET_TIERS) {
            const commuteMode = COMMUTE_MODES[count % COMMUTE_MODES.length];
            for (const outdoorWork of [false, true]) {
              for (const hasPurifier of [false, true]) {
                const usesIncenseOrCoil = count % 2 === 1;
                const profile: HouseholdProfile = {
                  city: 'Asansol',
                  pincode: '713301',
                  lat: 23.6889,
                  lng: 86.9661,
                  members: [
                    { id: 'm1', label: 'Child', ageGroup: 'child', conditions: ['asthma'] },
                  ],
                  homeType,
                  windows,
                  cookingFuel,
                  commuteMode,
                  schoolRunHour: 7,
                  outdoorWork,
                  budgetTier,
                  language: 'en',
                  hasPurifier,
                  usesIncenseOrCoil,
                };

                for (const hourly of HOUR_SETS) {
                  count++;
                  const r = calculateExposureReceipt(profile, hourly);
                  const b = calculateExposureBudgetBreakdown(profile, hourly);
                  const c = computeCigaretteEquivalentAid(r.avoidedDoseUgm3h);
                  const l = computeDualLedger({
                    receipt: r,
                    completedActionCount: 3,
                    totalPlanActions: 5,
                    communityActions: [
                      { actionKey: 'no_waste_burning', count: 3 },
                      { actionKey: 'clean_cooking_swap', count: usesIncenseOrCoil ? 0 : 2 },
                      { actionKey: 'transit_over_twowheeler', count: 5 },
                    ],
                    neighboursCount: 15,
                    days: 30,
                  });

                  expect(r.avoidedDoseUgm3h.low).toBeLessThanOrEqual(r.avoidedDoseUgm3h.mid);
                  expect(r.avoidedDoseUgm3h.mid).toBeLessThanOrEqual(r.avoidedDoseUgm3h.high);
                  expect(b.consumedRange.low).toBeLessThanOrEqual(b.consumedRange.mid);
                  expect(b.consumedRange.mid).toBeLessThanOrEqual(b.consumedRange.high);
                  expect(
                    b.dotsBySource.outdoor +
                      b.dotsBySource.commute +
                      b.dotsBySource.indoor +
                      b.dotsBySource.unused,
                  ).toBe(b.totalDots);
                  expect(l.communityScaled30DaysGrams.low).toBeLessThanOrEqual(
                    l.communityScaled30DaysGrams.high,
                  );

                  hasher.update(JSON.stringify({ r, b, c, l }));
                }
              }
            }
          }
        }
      }
    }

    expect(count).toBe(2304);
    expect(hasher.digest('hex')).toBe(
      'dfad3d39e7cf91cbbc93ac0fbd6b518988b37a23b2156d255750f8dc012d8d10',
    );
  });

  it('handles zero-hour & extreme PM2.5 impactEngine edge cases identically to e18f73e', () => {
    const profile: HouseholdProfile = {
      city: 'Asansol',
      pincode: '713301',
      lat: 23.6889,
      lng: 86.9661,
      members: [{ id: 'm1', label: 'Senior', ageGroup: 'senior', conditions: ['copd'] }],
      homeType: 'kutcha',
      windows: 'leaky',
      cookingFuel: 'biomass',
      commuteMode: 'walk',
      schoolRunHour: 8,
      outdoorWork: true,
      budgetTier: '0',
      language: 'en',
      hasPurifier: false,
      usesIncenseOrCoil: true,
    };

    const zeroReceipt = calculateExposureReceipt(profile, []);
    expect(zeroReceipt.hoursAnalyzed).toBe(0);
    expect(zeroReceipt.baselineDailyDoseUgm3h).toBe(0);
    expect(zeroReceipt.avoidedDoseUgm3h).toEqual({ low: 0, mid: 0, high: 0 });

    const zeroBudget = calculateExposureBudgetBreakdown(profile, []);
    expect(zeroBudget.filledDotsCount).toBe(0);
    expect(zeroBudget.dotsBySource.unused).toBe(48);

    const extremeBudget = calculateExposureBudgetBreakdown(profile, makeHourly(1200));
    expect(extremeBudget.consumedRange.mid).toBeGreaterThan(extremeBudget.dailyBudgetUgm3h);
    expect(extremeBudget.filledDotsCount).toBe(48);
    expect(extremeBudget.dotsBySource.unused).toBe(0);
  });

  it('matches e18f73e habits validation accept/reject, defaults normalization, and score computation', () => {
    for (const validAxis of ['commute', 'cooking', 'ventilation', 'mask', 'community']) {
      expect(HabitAxisSchema.safeParse(validAxis).success).toBe(true);
    }
    expect(HabitAxisSchema.safeParse('invalid_axis').success).toBe(false);

    const invalidCases: unknown[] = [
      [{ date: '28-11-2026', completedCount: 1, axes: {} }],
      [{ date: '2026-11-28', completedCount: 1.5, axes: {} }],
      [{ date: '2026-11-28', completedCount: 21, axes: {} }],
      [{ date: '2026-11-28', completedCount: -1, axes: {} }],
      [{ date: '2026-11-28', completedCount: 1, axes: { mask: -1 } }],
      [{ date: '2026-11-28', completedCount: 1, axes: { mask: 6 } }],
      [{ date: '2026-11-28', completedCount: 1, axes: { mask: 1.2 } }],
      [{ date: '2026-11-28', completedCount: 1 }],
      { date: '2026-11-28' },
      null,
      'bad',
    ];
    for (const bad of invalidCases) {
      expect(HabitLogSchema.safeParse(bad).success).toBe(false);
    }

    const partial = HabitLogSchema.safeParse([
      { date: '2026-11-28', completedCount: 2, axes: { commute: 2, extraKey: 99 }, extra: true },
    ]);
    expect(partial.success).toBe(true);
    if (partial.success) {
      expect(partial.data).toEqual([
        {
          date: '2026-11-28',
          completedCount: 2,
          axes: { commute: 2, cooking: 0, ventilation: 0, mask: 0, community: 0 },
        },
      ]);
    }
    expect(
      HabitDayEntrySchema.safeParse({ date: '2026-11-28', completedCount: 0, axes: {} }).success,
    ).toBe(true);

    const refDate = new Date('2026-11-29T12:00:00Z');
    const multiLog = HabitLogSchema.parse([
      { date: '2026-11-25', completedCount: 1, axes: { commute: 1 } },
      { date: '2026-11-26', completedCount: 2, axes: { commute: 1, cooking: 1 } },
      {
        date: '2026-11-28',
        completedCount: 4,
        axes: { commute: 1, cooking: 1, ventilation: 1, mask: 1 },
      },
      {
        date: '2026-11-29',
        completedCount: 5,
        axes: { commute: 2, cooking: 1, ventilation: 1, community: 1 },
      },
    ]);

    const summary = computeHabitSummary(multiLog, refDate, 35);
    expect(summary.totalCompletedActions).toBe(12);
    expect(summary.activeDaysCount).toBe(4);
    expect(summary.currentStreak).toBe(2);
    expect(summary.bestStreak).toBe(2);
    expect(summary.heatmap).toHaveLength(35);
    expect(summary.heatmap[34]).toEqual({
      date: '2026-11-29',
      completedCount: 5,
      level: 3,
      patternLabel: '5+ actions',
    });
    expect(summary.radarScores).toEqual([
      { axis: 'commute', label: 'Commute', score: 0.71, percent: 71 },
      { axis: 'cooking', label: 'Cooking', score: 0.43, percent: 43 },
      { axis: 'ventilation', label: 'Ventilation', score: 0.29, percent: 29 },
      { axis: 'mask', label: 'Mask/Protection', score: 0.14, percent: 14 },
      { axis: 'community', label: 'Community', score: 0.14, percent: 14 },
    ]);

    const upserted = upsertTodayHabitEntry(multiLog, {
      completedCategories: ['commute', 'cooking', 'mask', 'vulnerable', 'ventilation'],
      joinedPledgesCount: 2,
      extraAxes: { ventilation: 1, community: 2 },
      today: refDate,
    });
    expect(upserted.find((e) => e.date === '2026-11-29')).toEqual({
      date: '2026-11-29',
      completedCount: 9,
      axes: {
        commute: 1,
        cooking: 1,
        ventilation: 2,
        mask: 2,
        community: 4,
      },
    });
  });
});
