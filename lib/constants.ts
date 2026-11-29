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
/** Milliseconds per second (`1_000`). */
export const MS_PER_SECOND = 1_000;
/** Milliseconds per minute (`60_000`). */
export const MS_PER_MINUTE = 60_000;
/** Milliseconds per hour (`3_600_000`). */
export const MS_PER_HOUR = 3_600_000;
/** Milliseconds per 24-hour day (`86_400_000`). */
export const MS_PER_DAY = 86_400_000;
/** Seconds per hour (`3_600`). */
export const SECONDS_PER_HOUR = 3_600;
/** Minutes per hour (`60`). */
export const MINUTES_PER_HOUR = 60;
/** Hours per day (`24`). */
export const HOURS_PER_DAY = 24;
/** Minutes per 24-hour day (`1_440`). */
export const MINUTES_PER_DAY = 1_440;
/** Mean volumetric Earth radius in kilometres used for Haversine distance checks. */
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
/** Default TTL for server-side LRU responses (12 minutes). */
export const DEFAULT_CACHE_TTL_MS = 12 * MS_PER_MINUTE;
/** Cache TTL for generated daily protection plans (10 minutes). */
export const PLAN_CACHE_TTL_MS = 10 * MS_PER_MINUTE;
/** Cache TTL for grounded assistant answers (2 minutes). */
export const ASSISTANT_CACHE_TTL_MS = 2 * MS_PER_MINUTE;
/** Cache TTL for forward location geocoding lookups (15 minutes). */
export const GEOCODE_CACHE_TTL_MS = 15 * MS_PER_MINUTE;
/** Cache TTL for OpenAQ station and sensor queries (15 minutes). */
export const OPENAQ_CACHE_TTL_MS = 15 * MS_PER_MINUTE;
/** Cache TTL for reverse-geocoding lookups (60 minutes). */
export const REVGEO_CACHE_TTL_MS = 60 * MS_PER_MINUTE;

/** WHO 2021 24-hour fine particulate matter (PM2.5) guideline in µg/m³. */
export const WHO_24H_PM25_UGM3 = 15;

/** Default HTTP timeout (ms) for upstream weather and geocoding requests. */
export const DEFAULT_UPSTREAM_TIMEOUT_MS = 5_000;
/** Extended HTTP timeout (ms) for OpenAQ and LLM calls that tolerate slower first-byte latency. */
export const EXTENDED_UPSTREAM_TIMEOUT_MS = 7_000;
/** Backoff delay (ms) before retrying a transient upstream failure. */
export const UPSTREAM_RETRY_DELAY_MS = 350;

/** Maximum age (24 hours) for an OpenAQ station to qualify as usable backup telemetry. */
export const OPENAQ_MAX_STATION_AGE_MS = 24 * MS_PER_HOUR;
/** Freshness threshold (3 hours) below which an OpenAQ reading counts as live measured data. */
export const OPENAQ_LIVE_CURRENT_AGE_MS = 3 * MS_PER_HOUR;
/** Upper plausibility bound (µg/m³) filtering corrupted PM2.5 sensor spikes. */
export const OPENAQ_MAX_PLAUSIBLE_PM25 = 2_000;
/** Spatial search radius (25 km in metres) for discovering nearby OpenAQ monitors. */
export const OPENAQ_SEARCH_RADIUS_METERS = 25_000;
/** Maximum number of OpenAQ stations requested per coordinate lookup. */
export const OPENAQ_STATION_LIMIT = 25;

// ── UI toast / clipboard feedback duration ──────────────────────────────────────
/** Duration (ms) before temporary "Copied" feedback resets in the UI. */
export const COPY_FEEDBACK_MS = 2_400;
