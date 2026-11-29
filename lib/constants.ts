/**
 * Shared domain ranking tables, physical/time unit constants, and household sensitivity
 * predicates imported by both server modules (`lib/`) and client modules (`src/`).
 * Keep Node-only imports out of this file so client bundles stay pure.
 */
import type { BudgetTier, CostTier, HouseholdMember } from './types.ts';

/** Sort rank ordering intervention actions strictly Rs 0 / free first. */
export const COST_ORDER: Readonly<Record<CostTier, number>> = {
  free: 0,
  low: 1,
  medium: 2,
} as const;

/** Numeric rank for household monthly air-protection budget tiers. */
export const BUDGET_RANK: Readonly<Record<BudgetTier, number>> = {
  '0': 0,
  '500': 1,
  '5000': 2,
} as const;

/** Returns `true` when an intervention or hack cost tier fits within the household budget tier. */
export function isTierAffordable(tier: CostTier, budget: BudgetTier): boolean {
  return COST_ORDER[tier] <= BUDGET_RANK[budget];
}

/**
 * Returns `true` if any member is an infant, child, senior, or carries a non-`'none'`
 * health condition that heightens susceptibility to PM2.5 smog exposure.
 */
export function hasSensitiveHouseholdMember(
  members: ReadonlyArray<Pick<HouseholdMember, 'ageGroup' | 'conditions'>>,
): boolean {
  return members.some(
    (member) =>
      member.ageGroup === 'infant' ||
      member.ageGroup === 'child' ||
      member.ageGroup === 'senior' ||
      member.conditions.some((condition) => condition !== 'none'),
  );
}

// ── Time & Earth geometry constants (unit-suffixed) ─────────────────────────────
export const MS_PER_SECOND = 1_000;
export const MS_PER_MINUTE = 60_000;
export const MS_PER_HOUR = 3_600_000;
export const MS_PER_DAY = 86_400_000;
export const SECONDS_PER_HOUR = 3_600;
export const MINUTES_PER_HOUR = 60;
export const HOURS_PER_DAY = 24;
export const MINUTES_PER_DAY = 1_440;
export const EARTH_RADIUS_KM = 6_371;

/** Number of digits retained when storing or keying GPS coordinates (4 decimals ≈ 11 m). */
export const COORD_ROUNDING_FACTOR = 10_000;

/** Rounds latitude/longitude to 4 decimal places (~11 m accuracy) to protect address precision. */
export function roundCoordinate(coord: number): number {
  return Math.round(coord * COORD_ROUNDING_FACTOR) / COORD_ROUNDING_FACTOR;
}

/** Rounds a number to 1 or 2 decimal places deterministically. */
export function roundToDecimals(value: number, decimals: 1 | 2): number {
  const factor = decimals === 1 ? 10 : 100;
  return Math.round(value * factor) / factor;
}

// ── Server cache TTL & upstream limits ──────────────────────────────────────────
export const DEFAULT_CACHE_TTL_MS = 12 * MS_PER_MINUTE;
export const PLAN_CACHE_TTL_MS = 10 * MS_PER_MINUTE;
export const ASSISTANT_CACHE_TTL_MS = 2 * MS_PER_MINUTE;
export const GEOCODE_CACHE_TTL_MS = 15 * MS_PER_MINUTE;
export const OPENAQ_CACHE_TTL_MS = 15 * MS_PER_MINUTE;
export const REVGEO_CACHE_TTL_MS = 60 * MS_PER_MINUTE;

export const WHO_24H_PM25_UGM3 = 15;

export const DEFAULT_UPSTREAM_TIMEOUT_MS = 5_000;
export const EXTENDED_UPSTREAM_TIMEOUT_MS = 7_000;
export const UPSTREAM_RETRY_DELAY_MS = 350;

export const OPENAQ_MAX_STATION_AGE_MS = 24 * MS_PER_HOUR;
export const OPENAQ_LIVE_CURRENT_AGE_MS = 3 * MS_PER_HOUR;
export const OPENAQ_MAX_PLAUSIBLE_PM25 = 2_000;
export const OPENAQ_SEARCH_RADIUS_METERS = 25_000;
export const OPENAQ_STATION_LIMIT = 25;

// ── UI toast / clipboard feedback duration ──────────────────────────────────────
export const COPY_FEEDBACK_MS = 2_400;
