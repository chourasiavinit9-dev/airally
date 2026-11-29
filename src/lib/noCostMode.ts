/**
 * Equity-first (₹0) intervention filter sorting zero-spend actions and indoor hacks by impact/effort.
 */
import type { HackEntry, PlanAction } from '../../lib/types.ts';

/** Zero-cost 5-minute action ranked for immediate smog relief. */
export interface FiveMinuteQuickAction {
  id: string;
  title: string;
  effortMinutes: number;
  estimatedImpactScore: number; // 1..10
  impactPerMinute: number;
  why: string;
  cost_tier: 'free';
}

const EFFORT_BY_CATEGORY: Record<PlanAction['category'], number> = {
  vulnerable: 2,
  ventilation: 2,
  cooking: 2,
  mask: 2,
  outdoor: 3,
  commute: 4,
  general: 5,
};

const IMPACT_BY_CATEGORY: Record<PlanAction['category'], number> = {
  vulnerable: 9.5,
  ventilation: 9,
  cooking: 8.5,
  mask: 8,
  outdoor: 7.5,
  commute: 7,
  general: 6,
};

/**
 * Filter plan actions strictly to zero-spend (cost_tier === 'free') when No-Cost Action Mode is active,
 * ordered by estimated impact per unit effort. Never returns any paid item.
 */
export function filterZeroCostActions(actions: PlanAction[]): PlanAction[] {
  return actions
    .filter((a) => a.cost_tier === 'free')
    .sort((a, b) => {
      const scoreA = (IMPACT_BY_CATEGORY[a.category] ?? 6) / (EFFORT_BY_CATEGORY[a.category] ?? 4);
      const scoreB = (IMPACT_BY_CATEGORY[b.category] ?? 6) / (EFFORT_BY_CATEGORY[b.category] ?? 4);
      return scoreB - scoreA;
    });
}

/**
 * Filter indoor hacks strictly to zero-spend (cost_tier === 'free') when No-Cost Action Mode is active,
 * ordered by estimated impact per step count (effort proxy). Never returns any paid item.
 */
export function filterZeroCostHacks(hacks: HackEntry[]): HackEntry[] {
  const parseMidPct = (rangeText: string): number => {
    const nums = rangeText.match(/\d+/g)?.map(Number) ?? [20];
    if (nums.length === 1) return nums[0];
    return (nums[0] + nums[1]) / 2;
  };

  return hacks
    .filter((h) => h.cost_tier === 'free')
    .sort((a, b) => {
      const effA = Math.max(1, a.steps.length);
      const effB = Math.max(1, b.steps.length);
      return (
        parseMidPct(b.pm25_reduction_range) / effB - parseMidPct(a.pm25_reduction_range) / effA
      );
    });
}

/**
 * Build the short "Do this in 5 minutes" zero-spend top list ordered by estimated impact per minute.
 */
export function buildFiveMinuteQuickList(actions: PlanAction[]): FiveMinuteQuickAction[] {
  const freeOnly = filterZeroCostActions(actions);
  const mapped: FiveMinuteQuickAction[] = freeOnly.map((a) => {
    const effortMinutes = Math.min(5, EFFORT_BY_CATEGORY[a.category] ?? 3);
    const estimatedImpactScore = IMPACT_BY_CATEGORY[a.category] ?? 6.5;
    return {
      id: a.id,
      title: a.title,
      effortMinutes,
      estimatedImpactScore,
      impactPerMinute: Math.round((estimatedImpactScore / effortMinutes) * 10) / 10,
      why: a.why,
      cost_tier: 'free',
    };
  });

  if (mapped.length > 0) {
    return mapped.sort((a, b) => b.impactPerMinute - a.impactPerMinute).slice(0, 4);
  }

  return [
    {
      id: 'fallback-seal',
      title: 'Close exterior windows & place a damp rolled towel along the front door gap',
      effortMinutes: 2,
      estimatedImpactScore: 9,
      impactPerMinute: 4.5,
      why: 'Immediately slows outdoor peak PM2.5 infiltration at ₹0 cost.',
      cost_tier: 'free',
    },
    {
      id: 'fallback-cook',
      title: 'Close kitchen door and cover pots with lids while cooking',
      effortMinutes: 1,
      estimatedImpactScore: 8,
      impactPerMinute: 8.0,
      why: 'Prevents indoor cooking smoke from spreading to bedrooms.',
      cost_tier: 'free',
    },
    {
      id: 'fallback-incense',
      title: 'Skip incense sticks, dhoop, and mosquito coils today',
      effortMinutes: 1,
      estimatedImpactScore: 7.5,
      impactPerMinute: 7.5,
      why: 'Removes preventable indoor fine-particle spikes.',
      cost_tier: 'free',
    },
  ];
}
