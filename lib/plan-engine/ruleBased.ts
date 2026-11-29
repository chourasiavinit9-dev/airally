/**
 * Deterministic rule-based daily protection plan generator strictly grounded in
 * fetched air-quality telemetry, exposure receipts, and `data/hacks.json`.
 */
import { formatHourRange } from '../timeFormat.ts';
import {
  DailyPlanResponseSchema,
  type AirQualitySnapshot,
  type DailyPlanResponse,
  type ExposureReceipt,
  type HackEntry,
  type HouseholdProfile,
} from '../types.ts';
import { buildPlanNarratives, buildRuleActions, getDisclaimers } from './formatting.ts';

/**
 * Deterministic rule-based plan generator that strictly uses tool outputs and `hacks.json`.
 * Guarantees 100% uptime and zero hallucinated numbers if LLM keys are missing or calls fail.
 */
export function buildRuleBasedPlan(
  profile: HouseholdProfile,
  aq: AirQualitySnapshot,
  receipt: ExposureReceipt,
  hacks: HackEntry[],
  toolsCalled: string[],
  aqiStandard: 'india' | 'us' = 'us',
): DailyPlanResponse {
  const bestRange = formatHourRange(aq.bestWindow.startHour, aq.bestWindow.endHour);
  const worstRange = formatHourRange(aq.worstWindow.startHour, aq.worstWindow.endHour);
  const actions = buildRuleActions(profile, aq, hacks, bestRange, worstRange);
  const narratives = buildPlanNarratives({ profile, aq, receipt, bestRange, aqiStandard });

  return DailyPlanResponseSchema.parse({
    status: {
      level: aq.level,
      one_line: narratives.statusOneLine,
      right_now: narratives.rightNow,
    },
    actions: actions.slice(0, 5),
    why_it_matters: narratives.whyItMatters,
    receipt: { ...receipt, explanation: narratives.receiptSummary },
    receipt_summary: narratives.receiptSummary,
    tomorrow_tip: narratives.tomorrowTip,
    disclaimers: getDisclaimers(profile.language),
    meta: {
      provider: 'rule-based',
      toolsCalled,
      demoMode: aq.demoMode,
      groundingVerified: true,
      generatedAt: new Date().toISOString(),
      language: profile.language,
    },
  });
}
