/**
 * Deterministic route and what-if departure simulator computing exposure, CO2, time, and INR trade-offs.
 */
import type { ForecastHour, RangeNumber } from '../../lib/types.ts';
import {
  ALL_TRANSPORT_MODES,
  TRANSPORT_MODE_ASSUMPTIONS,
  type TransportMode,
} from './assumptions.ts';

/** Relative priority weights for multi-criteria route scoring (`0..100` each). */
export interface ScenarioWeights {
  exposure: number; // 0..100
  emissions: number; // 0..100
  time: number; // 0..100
  cost: number; // 0..100
}

/** Default multi-criteria scoring weights favoring exposure reduction (`45%`). */
export const DEFAULT_SCENARIO_WEIGHTS: ScenarioWeights = {
  exposure: 45,
  emissions: 25,
  time: 20,
  cost: 10,
};

/** Optional household custom fare parameters replacing built-in transport cost defaults. */
export interface CustomFareOverride {
  baseFareInr?: number;
  farePerKmInr?: number;
}

/** Input parameters for evaluating a commute route across modes and departure hours. */
export interface TripScenarioInput {
  distanceKm: number;
  departureHour: number; // 0..23
  availableModes: TransportMode[];
  hourly: ForecastHour[];
  hasSensitiveMember: boolean;
  weights?: ScenarioWeights;
  customFares?: Partial<Record<TransportMode, CustomFareOverride>>;
  candidateDepartureHours?: number[];
  noCostOnly?: boolean;
}

/** Computed per-mode / per-departure-hour exposure, emissions, duration, cost, and weighted score. */
export interface TripOptionMetrics {
  id: string;
  mode: TransportMode;
  modeLabel: string;
  modeShortCode: string;
  modeSymbol: string;
  departureHour: number;
  departureLabel: string;
  ambientPm25: number;
  missingHourFallbackUsed: boolean;
  exposureUgm3h: RangeNumber;
  co2Grams: RangeNumber;
  pm25Grams: RangeNumber;
  doorToDoorMinutes: RangeNumber;
  costInr: RangeNumber;
  isZeroCost: boolean;
  hasIllustrativeFactors: boolean;
  score: number; // 0..100 (higher = better under chosen weights)
  rank: number;
}

/** Safety override banner triggered when ambient departure PM2.5 reaches hazardous levels. */
export interface SafetyOverrideNotice {
  active: boolean;
  departurePm25: number;
  headline: string;
  recommendations: string[];
}

/** Complete evaluated route comparison with recommended choice and limitation caveat. */
export interface ScenarioEvaluationResult {
  options: TripOptionMetrics[];
  recommendedOption: TripOptionMetrics | null;
  safetyOverride: SafetyOverrideNotice;
  normalizedWeights: ScenarioWeights;
  tradeoffExplanation: string;
  limitationNote: string;
}

/** Paired comparison metrics showing what-if deltas between baseline and alternative options. */
export interface WhatIfDelta {
  exposureDeltaMidUgm3h: number;
  exposureDeltaPct: number;
  co2DeltaMidGrams: number;
  timeDeltaMidMinutes: number;
  costDeltaMidInr: number;
  summary: string;
}

/** Plain disclaimer highlighting area-level vs street-level PM2.5 uncertainty. */
export const ROUTE_LIMITATION_NOTE =
  'Uses area-level air data; street-level conditions and in-vehicle ventilation vary.';

/** PM2.5 threshold (µg/m³) above which route recommendations trigger a hazardous safety override. */
export const HAZARDOUS_PM25_THRESHOLD = 225;

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

import { formatHour24 } from '../../lib/timeFormat.ts';
export { formatHour24 };

function normalizeWeights(weights: ScenarioWeights = DEFAULT_SCENARIO_WEIGHTS): ScenarioWeights {
  const e = Math.max(0, Number.isFinite(weights.exposure) ? weights.exposure : 0);
  const em = Math.max(0, Number.isFinite(weights.emissions) ? weights.emissions : 0);
  const t = Math.max(0, Number.isFinite(weights.time) ? weights.time : 0);
  const c = Math.max(0, Number.isFinite(weights.cost) ? weights.cost : 0);
  const sum = e + em + t + c;
  if (sum <= 0) {
    return { exposure: 25, emissions: 25, time: 25, cost: 25 };
  }
  return {
    exposure: round1((e / sum) * 100),
    emissions: round1((em / sum) * 100),
    time: round1((t / sum) * 100),
    cost: round1((c / sum) * 100),
  };
}

/**
 * Look up hourly PM2.5 safely. If the requested hour is missing from the forecast array,
 * falls back deterministically to the nearest available hour (or 0 if forecast is empty).
 */
function resolveHourlyPm25(
  hourly: ForecastHour[],
  targetHour: number,
): { pm25: number; missingHourFallbackUsed: boolean } {
  const h = ((Math.floor(targetHour) % 24) + 24) % 24;
  const exact = hourly.find((item) => item.hour === h && Number.isFinite(item.pm25));
  if (exact) {
    return { pm25: Math.max(0, exact.pm25), missingHourFallbackUsed: false };
  }
  if (hourly.length === 0) {
    return { pm25: 0, missingHourFallbackUsed: true };
  }
  let nearest = hourly[0];
  let bestDist = 99;
  for (const item of hourly) {
    if (!Number.isFinite(item.pm25)) continue;
    const dist = Math.min(Math.abs(item.hour - h), 24 - Math.abs(item.hour - h));
    if (dist < bestDist) {
      bestDist = dist;
      nearest = item;
    }
  }
  return { pm25: Math.max(0, nearest.pm25), missingHourFallbackUsed: true };
}

/**
 * Evaluate a single (mode, departureHour, distanceKm) trip option as low/mid/high ranges.
 * Guaranteed monotone in ambient PM2.5: lower PM2.5 at a cleaner hour NEVER raises estimated exposure.
 */
export function evaluateTripOption(params: {
  mode: TransportMode;
  distanceKm: number;
  departureHour: number;
  hourly: ForecastHour[];
  customFare?: CustomFareOverride;
}): Omit<TripOptionMetrics, 'score' | 'rank'> {
  const safeDist = Math.max(0, Number.isFinite(params.distanceKm) ? params.distanceKm : 0);
  const hour = ((Math.floor(params.departureHour) % 24) + 24) % 24;
  const factors = TRANSPORT_MODE_ASSUMPTIONS[params.mode];
  const { pm25: ambientPm25, missingHourFallbackUsed } = resolveHourlyPm25(params.hourly, hour);

  // Door-to-door time (minutes): fastest speed -> low duration; slowest speed -> high duration
  const durationHoursLow = safeDist > 0 ? safeDist / factors.speedKmh.high : 0;
  const durationHoursMid = safeDist > 0 ? safeDist / factors.speedKmh.mid : 0;
  const durationHoursHigh = safeDist > 0 ? safeDist / factors.speedKmh.low : 0;

  const doorToDoorMinutes: RangeNumber = {
    low: round1(durationHoursLow * 60),
    mid: round1(durationHoursMid * 60),
    high: round1(durationHoursHigh * 60),
  };

  // Exposure (ug/m3-hours) = hourly PM2.5 * trip duration (hours) * per-mode exposure factor
  const exposureUgm3h: RangeNumber = {
    low: round1(ambientPm25 * durationHoursLow * factors.exposureFactor.low),
    mid: round1(ambientPm25 * durationHoursMid * factors.exposureFactor.mid),
    high: round1(ambientPm25 * durationHoursHigh * factors.exposureFactor.high),
  };

  // Emissions from per-km factors
  const co2Grams: RangeNumber = {
    low: round1(safeDist * factors.co2GramsPerKm.low),
    mid: round1(safeDist * factors.co2GramsPerKm.mid),
    high: round1(safeDist * factors.co2GramsPerKm.high),
  };

  const pm25Grams: RangeNumber = {
    low: round3(safeDist * factors.pm25GramsPerKm.low),
    mid: round3(safeDist * factors.pm25GramsPerKm.mid),
    high: round3(safeDist * factors.pm25GramsPerKm.high),
  };

  // Cost estimate from user-editable fares (zero if distance === 0)
  const baseFare =
    safeDist === 0 ? 0 : Math.max(0, params.customFare?.baseFareInr ?? factors.baseFareInr);
  const rawCustomPerKm = params.customFare?.farePerKmInr;
  const customPerKm =
    typeof rawCustomPerKm === 'number' && Number.isFinite(rawCustomPerKm)
      ? Math.max(0, rawCustomPerKm)
      : null;

  const perKmLow = customPerKm !== null ? customPerKm * 0.9 : factors.defaultFareInrPerKm.low;
  const perKmMid = customPerKm !== null ? customPerKm : factors.defaultFareInrPerKm.mid;
  const perKmHigh = customPerKm !== null ? customPerKm * 1.1 : factors.defaultFareInrPerKm.high;

  const costInr: RangeNumber = {
    low: round1(baseFare + safeDist * perKmLow),
    mid: round1(baseFare + safeDist * perKmMid),
    high: round1(baseFare + safeDist * perKmHigh),
  };

  const hasIllustrativeFactors =
    !factors.exposureFactor.verified ||
    !factors.co2GramsPerKm.verified ||
    !factors.pm25GramsPerKm.verified ||
    !factors.speedKmh.verified ||
    !factors.defaultFareInrPerKm.verified;

  return {
    id: `${params.mode}@${hour}`,
    mode: params.mode,
    modeLabel: factors.label,
    modeShortCode: factors.shortCode,
    modeSymbol: factors.symbol,
    departureHour: hour,
    departureLabel: formatHour24(hour),
    ambientPm25: round1(ambientPm25),
    missingHourFallbackUsed,
    exposureUgm3h,
    co2Grams,
    pm25Grams,
    doorToDoorMinutes,
    costInr,
    isZeroCost: costInr.high === 0,
    hasIllustrativeFactors,
  };
}

/**
 * Evaluate all mode × departure-time combinations, apply safety override if hazardous for
 * sensitive household members, rank transparently by normalized weights, and emit a plain-language
 * trade-off summary built strictly from computed metrics.
 */
export function evaluateTripScenarios(input: TripScenarioInput): ScenarioEvaluationResult {
  const normalizedWeights = normalizeWeights(input.weights ?? DEFAULT_SCENARIO_WEIGHTS);
  const depHour = ((Math.floor(input.departureHour) % 24) + 24) % 24;
  const { pm25: departurePm25 } = resolveHourlyPm25(input.hourly, depHour);

  // Safety override: sensitive members during hazardous hours (>= 225 ug/m3)
  const isHazardousForSensitive =
    input.hasSensitiveMember && departurePm25 >= HAZARDOUS_PM25_THRESHOLD;

  const safetyOverride: SafetyOverrideNotice = isHazardousForSensitive
    ? {
        active: true,
        departurePm25: round1(departurePm25),
        headline: `Hazardous air at ${formatHour24(depHour)} (${Math.round(departurePm25)} µg/m³) for sensitive household members`,
        recommendations: [
          'Postpone non-essential travel until a lower-PM2.5 hour before optimising route mode.',
          'Choose an indoor or remote alternative (tele-visit, delivery, or rescheduled pickup) whenever possible.',
          'If travel is strictly unavoidable, use a sealed cabin or filtered transit with a well-fitted N95/FFP2 mask.',
        ],
      }
    : {
        active: false,
        departurePm25: round1(departurePm25),
        headline: '',
        recommendations: [],
      };

  // Candidate departure hours: usual, +1h, and cleanest daylight hour (deduplicated)
  let candidateHours = input.candidateDepartureHours;
  if (!candidateHours || candidateHours.length === 0) {
    const daylight = input.hourly.filter((h) => h.hour >= 10 && h.hour <= 16);
    const cleanestHour =
      daylight.length > 0
        ? daylight.reduce((best, cur) => (cur.pm25 < best.pm25 ? cur : best), daylight[0]).hour
        : 14;
    const set = new Set<number>([depHour, (depHour + 1) % 24, cleanestHour]);
    candidateHours = Array.from(set);
  }

  let modes =
    input.availableModes.length > 0
      ? input.availableModes
      : (ALL_TRANSPORT_MODES as TransportMode[]);

  if (input.noCostOnly) {
    modes = modes.filter((m) => TRANSPORT_MODE_ASSUMPTIONS[m].isZeroCostDefault);
  }

  const rawOptions: Array<Omit<TripOptionMetrics, 'score' | 'rank'>> = [];
  for (const mode of modes) {
    for (const hr of candidateHours) {
      rawOptions.push(
        evaluateTripOption({
          mode,
          distanceKm: input.distanceKm,
          departureHour: hr,
          hourly: input.hourly,
          customFare: input.customFares?.[mode],
        }),
      );
    }
  }

  if (rawOptions.length === 0) {
    return {
      options: [],
      recommendedOption: null,
      safetyOverride,
      normalizedWeights,
      tradeoffExplanation: 'Select at least one transport mode to compare route options.',
      limitationNote: ROUTE_LIMITATION_NOTE,
    };
  }

  // Min-max normalize each dimension (lower metric = higher score)
  const maxExp = Math.max(...rawOptions.map((o) => o.exposureUgm3h.mid), 0.0001);
  const minExp = Math.min(...rawOptions.map((o) => o.exposureUgm3h.mid));
  const maxCo2 = Math.max(...rawOptions.map((o) => o.co2Grams.mid), 0.0001);
  const minCo2 = Math.min(...rawOptions.map((o) => o.co2Grams.mid));
  const maxTime = Math.max(...rawOptions.map((o) => o.doorToDoorMinutes.mid), 0.0001);
  const minTime = Math.min(...rawOptions.map((o) => o.doorToDoorMinutes.mid));
  const maxCost = Math.max(...rawOptions.map((o) => o.costInr.mid), 0.0001);
  const minCost = Math.min(...rawOptions.map((o) => o.costInr.mid));

  const normGoodness = (val: number, min: number, max: number) => {
    if (max - min < 0.0001) return 1;
    return Math.max(0, Math.min(1, 1 - (val - min) / (max - min)));
  };

  const scored: TripOptionMetrics[] = rawOptions
    .map((opt) => {
      const expScore = normGoodness(opt.exposureUgm3h.mid, minExp, maxExp);
      const emScore = normGoodness(opt.co2Grams.mid, minCo2, maxCo2);
      const timeScore = normGoodness(opt.doorToDoorMinutes.mid, minTime, maxTime);
      const costScore = normGoodness(opt.costInr.mid, minCost, maxCost);

      const weighted =
        (expScore * normalizedWeights.exposure +
          emScore * normalizedWeights.emissions +
          timeScore * normalizedWeights.time +
          costScore * normalizedWeights.cost) /
        100;

      return {
        ...opt,
        score: Math.round(weighted * 100),
        rank: 1,
      };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.exposureUgm3h.mid - b.exposureUgm3h.mid;
    })
    .map((opt, idx) => ({ ...opt, rank: idx + 1 }));

  const top = scored[0];
  const lowestExp = [...scored].sort((a, b) => a.exposureUgm3h.mid - b.exposureUgm3h.mid)[0];
  const lowestEm = [...scored].sort((a, b) => a.co2Grams.mid - b.co2Grams.mid)[0];

  const tradeoffParts: string[] = [];
  if (safetyOverride.active) {
    tradeoffParts.push(
      `Safety first: ${formatHour24(depHour)} is hazardous (${Math.round(departurePm25)} µg/m³) — postpone or stay indoors before picking a route.`,
    );
  }
  tradeoffParts.push(
    `Top-ranked under your weights (${normalizedWeights.exposure}% exposure, ${normalizedWeights.emissions}% emissions, ${normalizedWeights.time}% time, ${normalizedWeights.cost}% cost): ${top.modeLabel} at ${top.departureLabel} (${top.exposureUgm3h.low}–${top.exposureUgm3h.high} µg/m³-h, ${top.co2Grams.low}–${top.co2Grams.high} g CO₂, ${top.doorToDoorMinutes.low}–${top.doorToDoorMinutes.high} min, ₹${top.costInr.low}–${top.costInr.high}).`,
  );
  if (lowestExp.id !== top.id) {
    tradeoffParts.push(
      `Lowest exposure option is ${lowestExp.modeLabel} at ${lowestExp.departureLabel} (${lowestExp.exposureUgm3h.low}–${lowestExp.exposureUgm3h.high} µg/m³-h).`,
    );
  }
  if (lowestEm.id !== top.id) {
    tradeoffParts.push(
      `Lowest emissions option is ${lowestEm.modeLabel} (${lowestEm.co2Grams.low}–${lowestEm.co2Grams.high} g CO₂).`,
    );
  }

  return {
    options: scored,
    recommendedOption: top,
    safetyOverride,
    normalizedWeights,
    tradeoffExplanation: tradeoffParts.join(' '),
    limitationNote: ROUTE_LIMITATION_NOTE,
  };
}

/**
 * Compute crisp before/after delta between a baseline trip and a "What if?" trip using the same engine.
 */
export function computeWhatIfDelta(
  baseline: Omit<TripOptionMetrics, 'score' | 'rank'>,
  whatIf: Omit<TripOptionMetrics, 'score' | 'rank'>,
): WhatIfDelta {
  const exposureDeltaMidUgm3h = round1(whatIf.exposureUgm3h.mid - baseline.exposureUgm3h.mid);
  const exposureDeltaPct =
    baseline.exposureUgm3h.mid > 0
      ? Math.round((exposureDeltaMidUgm3h / baseline.exposureUgm3h.mid) * 100)
      : 0;
  const co2DeltaMidGrams = round1(whatIf.co2Grams.mid - baseline.co2Grams.mid);
  const timeDeltaMidMinutes = round1(whatIf.doorToDoorMinutes.mid - baseline.doorToDoorMinutes.mid);
  const costDeltaMidInr = round1(whatIf.costInr.mid - baseline.costInr.mid);

  const expPhrase =
    exposureDeltaMidUgm3h < 0
      ? `cuts mid exposure by ${Math.abs(exposureDeltaMidUgm3h)} µg/m³-h (${Math.abs(exposureDeltaPct)}%)`
      : exposureDeltaMidUgm3h > 0
        ? `raises mid exposure by ${exposureDeltaMidUgm3h} µg/m³-h (+${exposureDeltaPct}%)`
        : 'keeps mid exposure unchanged';

  const co2Phrase =
    co2DeltaMidGrams < 0
      ? `saves ${Math.abs(co2DeltaMidGrams)} g CO₂`
      : co2DeltaMidGrams > 0
        ? `adds ${co2DeltaMidGrams} g CO₂`
        : 'same CO₂';

  const summary = `Switching from ${baseline.modeLabel} (${baseline.departureLabel}) to ${whatIf.modeLabel} (${whatIf.departureLabel}) ${expPhrase} and ${co2Phrase}.`;

  return {
    exposureDeltaMidUgm3h,
    exposureDeltaPct,
    co2DeltaMidGrams,
    timeDeltaMidMinutes,
    costDeltaMidInr,
    summary,
  };
}
