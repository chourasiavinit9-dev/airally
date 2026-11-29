/**
 * Deterministic daily routine block scheduler resolving overlaps into clean time windows.
 */
import { COST_ORDER, MINUTES_PER_DAY } from '../../lib/constants.ts';
import type {
  AirQualitySnapshot,
  DailyPlanResponse,
  HouseholdProfile,
  PlanAction,
} from '../../lib/types.ts';

/** Routine activity category displayed on the Day Planner timeline. */
export type PlannerBlockKind =
  'school_run' | 'outdoor_play' | 'errands' | 'ventilation' | 'cooking';

/** Scheduled non-overlapping daily block with start/end minute bounds and rationale. */
export interface PlannerBlock {
  id: string;
  kind: PlannerBlockKind;
  title: string;
  startMinute: number; // minutes from 00:00 (0..1440)
  endMinute: number; // strictly > startMinute, non-overlapping
  timeLabel: string;
  reason: string;
  lane: 0 | 1 | 2;
  severity: 'good' | 'caution' | 'alert';
}

function fmtMin(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.round(totalMinutes)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Resolve any overlaps so no two planner blocks occupy the same minute interval.
 */
export function resolveNonOverlappingBlocks(blocks: PlannerBlock[]): PlannerBlock[] {
  const sorted = [...blocks].sort((a, b) => a.startMinute - b.startMinute);
  const result: PlannerBlock[] = [];

  for (const block of sorted) {
    const duration = Math.max(20, block.endMinute - block.startMinute);
    let start = Math.max(0, Math.min(1440 - duration, block.startMinute));
    const prev = result[result.length - 1];
    if (prev && start < prev.endMinute) {
      start = Math.min(1440 - duration, prev.endMinute + 5);
    }
    const end = Math.min(1440, start + duration);
    if (end <= start) continue;
    result.push({
      ...block,
      startMinute: start,
      endMinute: end,
      timeLabel: `${fmtMin(start)}–${fmtMin(end)}`,
    });
  }

  return result;
}

/**
 * Deterministically build non-overlapping daily routine blocks from the household profile
 * and live/demo forecast windows. Every block carries a clear "why this time" reason.
 */
export function buildDailyPlannerBlocks(
  profile: HouseholdProfile,
  airQuality: AirQualitySnapshot | null,
): PlannerBlock[] {
  const bestStart = airQuality?.bestWindow.startHour ?? 13;
  const bestAvg = airQuality?.bestWindow.avgPm25 ?? 110;
  const worstStart = airQuality?.worstWindow.startHour ?? 7;
  const worstAvg = airQuality?.worstWindow.avgPm25 ?? 260;
  const schoolHour = profile.schoolRunHour ?? 8;

  const rawBlocks: PlannerBlock[] = [
    {
      id: 'blk-school',
      kind: 'school_run',
      title: 'School Run (N95 + Quick Drop)',
      startMinute: schoolHour * 60,
      endMinute: schoolHour * 60 + 40,
      timeLabel: '',
      reason: `Morning smog peaks near ${fmtMin(worstStart * 60)} (~${worstAvg} µg/m³). Keep drop-off brisk, wear a snug N95/FFP2, and shut car vents on recirculate.`,
      lane: 0,
      severity: 'alert',
    },
    {
      id: 'blk-cook-am',
      kind: 'cooking',
      title: 'Breakfast Cooking (Exhaust ON)',
      startMinute: Math.max((schoolHour + 1) * 60, 9 * 60),
      endMinute: Math.max((schoolHour + 1) * 60, 9 * 60) + 45,
      timeLabel: '',
      reason: `Keep kitchen door shut, cover pots with lids, and run exhaust so ${profile.cookingFuel.toUpperCase()} fumes do not add to trapped morning haze.`,
      lane: 1,
      severity: 'caution',
    },
    {
      id: 'blk-vent',
      kind: 'ventilation',
      title: '20m Cross-Ventilation Flush',
      startMinute: bestStart * 60,
      endMinute: bestStart * 60 + 25,
      timeLabel: '',
      reason: `Today's cleanest dispersion window averages ${bestAvg} µg/m³. Open opposite windows for 20 minutes to clear stale CO₂ and indoor cooking fumes.`,
      lane: 0,
      severity: 'good',
    },
    {
      id: 'blk-errands',
      kind: 'errands',
      title: 'Market & Errands Window',
      startMinute: bestStart * 60 + 35,
      endMinute: bestStart * 60 + 85,
      timeLabel: '',
      reason: `Shifting errands from evening peak into this afternoon slot cuts outdoor PM2.5 exposure sharply while winds mix the boundary layer.`,
      lane: 1,
      severity: 'good',
    },
    {
      id: 'blk-play',
      kind: 'outdoor_play',
      title: 'Kids Play / Short Walk',
      startMinute: bestStart * 60 + 95,
      endMinute: bestStart * 60 + 135,
      timeLabel: '',
      reason: `Scheduled at the tail of today's lowest-PM2.5 window before sunset cooling rebuilds the evening smog inversion.`,
      lane: 2,
      severity: bestAvg <= 55 ? 'good' : 'caution',
    },
    {
      id: 'blk-cook-pm',
      kind: 'cooking',
      title: 'Dinner Prep (Seal Windows First)',
      startMinute: 19 * 60 + 30,
      endMinute: 20 * 60 + 20,
      timeLabel: '',
      reason: `Close all exterior windows before sunset inversion sets in, isolate kitchen smoke, and skip incense sticks or mosquito coils tonight.`,
      lane: 1,
      severity: 'caution',
    },
  ];

  return resolveNonOverlappingBlocks(rawBlocks);
}

/**
 * Prioritize safety-critical actions first (mask/vulnerable/ventilation before general),
 * preserving free Rs 0 ordering within equal safety priority.
 */
export function getPrioritizedActions(plan: DailyPlanResponse | null): PlanAction[] {
  if (!plan) return [];
  const safetyOrder: Record<PlanAction['category'], number> = {
    vulnerable: 0,
    mask: 1,
    ventilation: 2,
    cooking: 3,
    outdoor: 4,
    commute: 5,
    general: 6,
  };
  return [...plan.actions].sort((a, b) => {
    const sDiff = safetyOrder[a.category] - safetyOrder[b.category];
    if (sDiff !== 0) return sDiff;
    return COST_ORDER[a.cost_tier] - COST_ORDER[b.cost_tier];
  });
}

/** Converts `nowDate` local wall-clock time into a `0–100` percentage across the 24h timeline. */
export function getPlayheadPercent(nowDate: Date): number {
  const totalMins = nowDate.getHours() * 60 + nowDate.getMinutes();
  return Math.max(0, Math.min(100, Math.round((totalMins / MINUTES_PER_DAY) * 1000) / 10));
}
