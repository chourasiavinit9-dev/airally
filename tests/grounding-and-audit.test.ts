import { describe, expect, it } from 'vitest';
import { computeDualLedger } from '../lib/ledger.ts';
import { verifyNumericGrounding } from '../lib/prompts/system.ts';
import {
  computeRoomRiskScore,
  filterAllowedRoomFeatures,
  mapFeaturesToFixes,
} from '../lib/room-auditor.ts';
import { buildDemoAirQualitySnapshot, getFilteredHacks, loadDemoSmogSeed } from '../lib/data-tools.ts';
import { buildRuleBasedPlan } from '../lib/plan-engine.ts';
import { calculateExposureReceipt } from '../lib/exposure.ts';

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

    expect(ledger10.communityScaled30DaysGrams.low).toBeLessThan(ledger10.communityScaled30DaysGrams.mid);
    expect(ledger10.communityScaled30DaysGrams.mid).toBeLessThan(ledger10.communityScaled30DaysGrams.high);
    expect(Math.round(ledger100.communityScaled30DaysGrams.mid)).toBe(
      Math.round(ledger10.communityScaled30DaysGrams.mid * 10)
    );
    expect(ledger10.personal.cleanAirScore).toBeGreaterThan(0);
  });
});
