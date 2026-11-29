import { describe, expect, it } from 'vitest';
import { computeDualLedger } from '../lib/ledger.ts';
import { verifyNumericGrounding } from '../lib/prompts/system.ts';
import {
  computeRoomRiskScore,
  filterAllowedRoomFeatures,
  mapFeaturesToFixes,
} from '../lib/room-auditor.ts';
import {
  buildDemoAirQualitySnapshot,
  getFilteredHacks,
  isStationFreshForLiveCurrent,
  loadDemoSmogSeed,
  selectFreshOpenAqLocations,
  selectNewestValidPm25Reading,
} from '../lib/data-tools.ts';
import { buildRuleBasedPlan } from '../lib/plan-engine.ts';
import {
  calculateExposureReceipt,
  indiaAqiCategoryLabel,
  pm25ToIndiaAqi,
} from '../lib/exposure.ts';

describe('LLM numeric grounding guard', () => {
  it('passes when LLM output only cites AQI/PM2.5 values returned by tools', () => {
    const toolValues = [274.5, 325, 109, 292, 15];
    const safeProse =
      'Current PM2.5 is 274.5 µg/m³ (AQI 325). Wait until afternoon when PM2.5 drops near 109 µg/m³, still above the 15 µg/m³ WHO guideline.';
    const result = verifyNumericGrounding(safeProse, toolValues);
    expect(result.verified).toBe(true);
    expect(result.ungroundedValues).toEqual([]);
  });

  it('rejects LLM output containing hallucinated AQI or PM2.5 values absent from tools', () => {
    const toolValues = [274.5, 325, 109];
    const hallucinatedProse =
      'Today AQI is 418 and PM2.5 reached 365 µg/m³ across the neighbourhood.';
    const result = verifyNumericGrounding(hallucinatedProse, toolValues);
    expect(result.verified).toBe(false);
    expect(result.ungroundedValues).toContain(418);
    expect(result.ungroundedValues).toContain(365);
  });

  it('ensures rule-based plan never emits ungrounded AQI/PM2.5 values', () => {
    const seed = loadDemoSmogSeed();
    const aq = buildDemoAirQualitySnapshot('unit-test');
    const receipt = calculateExposureReceipt(seed.demoFamily, aq.hourly);
    const hacks = getFilteredHacks(seed.demoFamily);
    const plan = buildRuleBasedPlan(seed.demoFamily, aq, receipt, hacks, [
      'get_air_quality',
      'get_forecast',
      'calc_exposure',
      'get_hacks',
    ]);

    const allowed = [
      aq.pm25,
      aq.aqi,
      aq.bestWindow.avgPm25,
      aq.worstWindow.avgPm25,
      receipt.baselineAvg24hPm25,
      receipt.plannedAvg24hPm25.low,
      receipt.plannedAvg24hPm25.mid,
      receipt.plannedAvg24hPm25.high,
      ...aq.hourly.flatMap((h) => [h.pm25, h.aqi]),
    ];

    const text = [
      plan.status.one_line,
      plan.status.right_now,
      plan.why_it_matters,
      plan.receipt_summary,
      ...plan.actions.map((a) => `${a.title} ${a.why}`),
    ].join(' ');

    expect(verifyNumericGrounding(text, allowed).verified).toBe(true);
    expect(plan.actions[0].cost_tier).toBe('free');
  });
});

describe('Room Auditor allowlist and deterministic risk scoring', () => {
  it('strictly rejects unlisted feature_ids from vision output', () => {
    const rawVisionOutput = [
      { feature_id: 'gas_stove_no_hood', what_saw: 'Open LPG burner', confidence: 'high' },
      { feature_id: 'invented_toxic_wall', what_saw: 'Hallucinated ID', confidence: 'high' },
      { feature_id: 'window_gap', what_saw: 'Crack near latch', confidence: 'medium' },
      { feature_id: 'gas_stove_no_hood', what_saw: 'Duplicate entry', confidence: 'low' },
    ];

    const filtered = filterAllowedRoomFeatures(rawVisionOutput);
    expect(filtered.map((f) => f.feature_id)).toEqual(['gas_stove_no_hood', 'window_gap']);
  });

  it('computes bounded 1-10 risk score and maps fixes across Free / DIY / Upgrade from hacks.json', () => {
    const { score, label } = computeRoomRiskScore(['gas_stove_no_hood', 'window_gap', 'incense']);
    expect(score).toBeGreaterThanOrEqual(1);
    expect(score).toBeLessThanOrEqual(10);
    expect(['High', 'Severe']).toContain(label);

    const fixes = mapFeaturesToFixes(['gas_stove_no_hood', 'window_gap']);
    expect(fixes.free.length).toBeGreaterThan(0);
    expect(fixes.diy.length).toBeGreaterThan(0);
    expect(fixes.upgrade.length).toBeGreaterThan(0);
  });
});

describe('Dual Ledger community emissions and neighbour scaling', () => {
  it('scales community emissions linearly by N neighbours over 30 days with low <= mid <= high', () => {
    const seed = loadDemoSmogSeed();
    const aq = buildDemoAirQualitySnapshot('unit-test');
    const receipt = calculateExposureReceipt(seed.demoFamily, aq.hourly);

    const ledger10 = computeDualLedger({
      receipt,
      completedActionCount: 3,
      totalPlanActions: 5,
      communityActions: [
        { actionKey: 'no_waste_burning', count: 10 },
        { actionKey: 'transit_over_twowheeler', count: 5 },
      ],
      neighboursCount: 10,
      days: 30,
    });

    const ledger100 = computeDualLedger({
      receipt,
      completedActionCount: 3,
      totalPlanActions: 5,
      communityActions: [
        { actionKey: 'no_waste_burning', count: 10 },
        { actionKey: 'transit_over_twowheeler', count: 5 },
      ],
      neighboursCount: 100,
      days: 30,
    });

    expect(ledger10.communityScaled30DaysGrams.low).toBeLessThan(
      ledger10.communityScaled30DaysGrams.mid,
    );
    expect(ledger10.communityScaled30DaysGrams.mid).toBeLessThan(
      ledger10.communityScaled30DaysGrams.high,
    );
    expect(Math.round(ledger100.communityScaled30DaysGrams.mid)).toBe(
      Math.round(ledger10.communityScaled30DaysGrams.mid * 10),
    );
    expect(ledger10.personal.cleanAirScore).toBeGreaterThan(0);
  });
});

describe('OpenAQ station freshness & proximity filtering', () => {
  it('excludes decommissioned stations (>24h old) and sorts active stations nearest-first', () => {
    const nowMs = Date.parse('2026-11-28T11:00:00Z');
    const selected = selectFreshOpenAqLocations(
      [
        {
          id: 13,
          name: 'Decommissioned 2018 Station',
          coordinates: { latitude: 28.75, longitude: 77.11 },
          datetimeLast: { utc: '2018-02-22T04:00:00Z' },
        },
        {
          id: 15,
          name: 'Dead Station No Timestamp',
          coordinates: { latitude: 28.56, longitude: 77.1 },
          datetimeLast: null,
        },
        {
          id: 50,
          name: 'Farther Active Station',
          coordinates: { latitude: 28.674, longitude: 77.131 },
          datetimeLast: { utc: '2026-11-28T04:15:00Z' },
        },
        {
          id: 17,
          name: 'Closest Active Station',
          coordinates: { latitude: 28.563, longitude: 77.186 },
          datetimeLast: { utc: '2026-11-28T04:15:00Z' },
        },
      ],
      28.6139,
      77.209,
      nowMs,
    );
    expect(selected.map((s) => s.id)).toEqual([17, 50]);
  });

  it('picks the newest recent PM2.5 sensor reading and ignores stale 2018 sensors or spikes >2000', () => {
    const nowMs = Date.parse('2026-11-28T11:00:00Z');
    const sensorIds = new Set([35, 12234787]);
    const reading = selectNewestValidPm25Reading(
      [
        { sensorsId: 35, value: 451, datetime: { utc: '2018-02-21T21:15:00Z' } },
        { sensorsId: 12234787, value: 4300, datetime: { utc: '2026-11-28T05:00:00Z' } },
        { sensorsId: 12234787, value: 174, datetime: { utc: '2026-11-28T04:15:00Z' } },
        { sensorsId: 12234787, value: 162, datetime: { utc: '2026-11-28T03:15:00Z' } },
      ],
      sensorIds,
      nowMs,
    );
    expect(reading?.value).toBe(174);
    expect(reading?.datetime?.utc).toBe('2026-11-28T04:15:00Z');
  });

  it('prevents >3h stale OpenAQ stations from overriding real-time current readings', () => {
    const nowMs = Date.parse('2026-11-28T11:15:00Z');
    expect(isStationFreshForLiveCurrent({ timestamp: '2026-11-28T10:15:00Z' }, nowMs)).toBe(true);
    expect(isStationFreshForLiveCurrent({ timestamp: '2026-11-28T02:00:00Z' }, nowMs)).toBe(false);
    expect(isStationFreshForLiveCurrent(null, nowMs)).toBe(false);
  });

  it('computes India CPCB NAQI accurately across Good, Satisfactory, Moderate, and Severe bands', () => {
    expect(pm25ToIndiaAqi(30)).toBe(50);
    expect(indiaAqiCategoryLabel(50)).toBe('Good');
    expect(pm25ToIndiaAqi(44.8)).toBe(75);
    expect(indiaAqiCategoryLabel(75)).toBe('Satisfactory');
    expect(pm25ToIndiaAqi(75)).toBe(151);
    expect(indiaAqiCategoryLabel(151)).toBe('Moderate');
    expect(pm25ToIndiaAqi(274.5)).toBe(420);
    expect(indiaAqiCategoryLabel(420)).toBe('Severe');

    const seed = loadDemoSmogSeed();
    const aq = buildDemoAirQualitySnapshot('unit-test');
    const receipt = calculateExposureReceipt(seed.demoFamily, aq.hourly);
    const hacks = getFilteredHacks(seed.demoFamily);
    const indiaPlan = buildRuleBasedPlan(
      seed.demoFamily,
      aq,
      receipt,
      hacks,
      ['get_air_quality'],
      'india',
    );
    expect(indiaPlan.status.one_line).toContain('India AQI 420');
    expect(indiaPlan.status.one_line).not.toContain('325');
  });
});
