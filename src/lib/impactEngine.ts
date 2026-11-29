/**
 * Core deterministic exposure physics, India CPCB NAQI / US EPA AQI math, dot-grid
 * WHO daily exposure budget breakdowns, and community dual-ledger calculations.
 */
import { roundToDecimals } from '../../lib/constants.ts';
import type {
  ExposureReceipt,
  ForecastHour,
  HouseholdProfile,
  RangeNumber,
} from '../../lib/types.client.ts';
import {
  ACTIVITY_FACTORS,
  CIGARETTE_EQUIVALENT_UGM3H,
  COMMUNITY_ACTION_FACTORS,
  COOKING_VENTILATION_RETENTION,
  INFILTRATION_FACTORS,
  INDOOR_SOURCE_UGM3,
  MASK_PENETRATION,
  PURIFIER_RETENTION_FACTOR,
  SEALING_REDUCTION_MULTIPLIER,
  WHO_24H_PM25_GUIDELINE,
  WHO_24H_PM25_GUIDELINE_UGM3,
  type CommunityActionKey,
} from './assumptions.ts';

/** Single hourly routine entry specifying outdoor duration, exertion activity, and indoor sources. */
export interface HourlyScheduleSlot {
  hour: number;
  minutesOutdoors: number;
  activity: keyof typeof ACTIVITY_FACTORS;
  isCookingHour: boolean;
  isIncenseHour: boolean;
}

/** Boolean toggle set controlling which household smog interventions are active. */
export interface PlanInterventionFlags {
  shiftOutdoorToCleanerWindow: boolean;
  sealAndCloseAtPeak: boolean;
  wearN95Outdoors: boolean;
  ventilateCookingAndSkipIncense: boolean;
  useDiyOrHepaPurifier: boolean;
}

/** Secondary communication-aid result translating avoided µg/m³·h into rough cigarette counts. */
export interface CigaretteEquivalentAid {
  cigarettesAvoided: RangeNumber;
  formulaText: string;
  disclaimerLabel: string;
  verified: boolean;
}

/** Aggregated household participation count for a specific community smog action. */
export interface LedgerActionCount {
  actionKey: CommunityActionKey;
  count: number;
}

/** Paired personal dose reduction and community PM2.5 / CO2 savings over N neighbours × D days. */
export interface DualLedgerResult {
  personal: {
    avoidedDoseUgm3h: RangeNumber;
    percentReduction: RangeNumber;
    completedRatio: number;
    cleanAirScore: number;
    cigaretteAid: CigaretteEquivalentAid;
  };
  communityDailyGrams: RangeNumber;
  communityDailyCo2Kg: RangeNumber;
  communityScaled30DaysGrams: RangeNumber;
  communityScaled30DaysKg: RangeNumber;
  communityScaled30DaysCo2Kg: RangeNumber;
  neighboursCount: number;
  days: number;
  breakdown: Array<{
    actionKey: CommunityActionKey;
    label: string;
    count: number;
    dailyGrams: RangeNumber;
    dailyCo2Kg: RangeNumber;
    citation: string;
    verified: boolean;
  }>;
  communicationAidNote: string;
}

const round1 = (n: number): number => roundToDecimals(n, 1);
const round2 = (n: number): number => roundToDecimals(n, 2);

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** Maps a household commute mode and outdoor-work flag onto an `ACTIVITY_FACTORS` key. */
export function getActivityForCommute(profile: HouseholdProfile): keyof typeof ACTIVITY_FACTORS {
  if (profile.outdoorWork) return 'cycling_or_outdoor_work';
  switch (profile.commuteMode) {
    case 'bike':
      return 'cycling_or_outdoor_work';
    case 'walk':
      return 'walking_commute';
    case 'two_wheeler':
      return 'two_wheeler_commute';
    case 'bus':
    case 'car':
    default:
      return 'car_or_bus_commute';
  }
}

/**
 * Build a 24-hour baseline routine schedule from the user's household profile.
 */
export function buildBaselineSchedule(profile: HouseholdProfile): HourlyScheduleSlot[] {
  const commuteActivity = getActivityForCommute(profile);
  const schoolHour = profile.schoolRunHour ?? 8;
  const eveningCommuteHour = 18;

  return Array.from({ length: 24 }, (_, hour) => {
    let minutesOutdoors = 0;
    let activity: keyof typeof ACTIVITY_FACTORS = 'resting_indoor';

    if (profile.outdoorWork && hour >= 9 && hour <= 16) {
      minutesOutdoors = 45;
      activity = 'cycling_or_outdoor_work';
    } else if (hour === schoolHour) {
      minutesOutdoors = 35;
      activity = commuteActivity;
    } else if (hour === eveningCommuteHour) {
      minutesOutdoors = 35;
      activity = commuteActivity;
    } else if (hour === 17) {
      minutesOutdoors = 20;
      activity = 'walking_commute';
    }

    const isCookingHour = hour === 8 || hour === 13 || hour === 20;
    const isIncenseHour = Boolean(profile.usesIncenseOrCoil) && (hour === 7 || hour === 19);

    return {
      hour,
      minutesOutdoors,
      activity,
      isCookingHour,
      isIncenseHour,
    };
  });
}

/**
 * Determine default recommended interventions respecting household budget (Rs 0 free options always on first).
 */
export function selectDefaultInterventions(profile: HouseholdProfile): PlanInterventionFlags {
  const canAffordN95 = profile.budgetTier !== '0';
  const canAffordPurifier = profile.hasPurifier || profile.budgetTier === '5000';

  return {
    shiftOutdoorToCleanerWindow: true,
    sealAndCloseAtPeak: true,
    wearN95Outdoors: canAffordN95,
    ventilateCookingAndSkipIncense: true,
    useDiyOrHepaPurifier: canAffordPurifier,
  };
}

/**
 * Shift flexible outdoor slots toward cleaner afternoon hours while honestly keeping unavoidable outdoor work.
 */
export function buildPlannedSchedule(
  baseline: HourlyScheduleSlot[],
  hourlySeries: ForecastHour[],
  profile: HouseholdProfile,
  flags: PlanInterventionFlags,
): HourlyScheduleSlot[] {
  if (!flags.shiftOutdoorToCleanerWindow || hourlySeries.length === 0) {
    return baseline.map((slot) => ({ ...slot }));
  }

  const daylight = hourlySeries.filter((h) => h.hour >= 11 && h.hour <= 16);
  const cleanestHour =
    daylight.length > 0
      ? daylight.reduce((best, cur) => (cur.pm25 < best.pm25 ? cur : best), daylight[0]).hour
      : 14;

  return baseline.map((slot) => {
    const next = { ...slot };

    if (!profile.outdoorWork && slot.hour === 17 && slot.minutesOutdoors > 0) {
      next.minutesOutdoors = 0;
    }

    if (!profile.outdoorWork && slot.hour === cleanestHour) {
      next.minutesOutdoors = Math.min(60, next.minutesOutdoors + 20);
      next.activity = 'walking_commute';
    }

    if (profile.outdoorWork && slot.minutesOutdoors > 0) {
      next.minutesOutdoors = Math.max(30, slot.minutesOutdoors - 10);
    }

    if (flags.ventilateCookingAndSkipIncense) {
      next.isIncenseHour = false;
    }

    return next;
  });
}

function getInfiltrationTriple(profile: HouseholdProfile): RangeNumber {
  const key = `${profile.homeType}_${profile.windows}` as keyof typeof INFILTRATION_FACTORS;
  const c = INFILTRATION_FACTORS[key] ?? INFILTRATION_FACTORS.apartment_leaky;
  return { low: c.low, mid: c.mid, high: c.high };
}

/**
 * Secondary communication aid: convert avoided PM2.5 exposure (ug/m3-hours) into
 * rough cigarette equivalents using the explicit Berkeley Earth rule-of-thumb
 * (~22 ug/m3 for 24h = 528 ug/m3-hours per cigarette).
 */
export function computeCigaretteEquivalentAid(
  avoidedDoseUgm3h: RangeNumber,
): CigaretteEquivalentAid {
  const lowCigs = round1(Math.max(0, avoidedDoseUgm3h.low) / CIGARETTE_EQUIVALENT_UGM3H.high);
  const midCigs = round1(Math.max(0, avoidedDoseUgm3h.mid) / CIGARETTE_EQUIVALENT_UGM3H.mid);
  const highCigs = round1(Math.max(0, avoidedDoseUgm3h.high) / CIGARETTE_EQUIVALENT_UGM3H.low);

  return {
    cigarettesAvoided: {
      low: Math.min(lowCigs, midCigs),
      mid: midCigs,
      high: Math.max(midCigs, highCigs),
    },
    formulaText: `cigarettes ≈ avoided_µg/m³·hours ÷ ${CIGARETTE_EQUIVALENT_UGM3H.mid} (22 µg/m³ × 24h rule-of-thumb)`,
    disclaimerLabel: 'Rough communication aid (illustrative, not a clinical equivalence)',
    verified: CIGARETTE_EQUIVALENT_UGM3H.verified,
  };
}

/**
 * Core deterministic exposure engine:
 *   Headline metric: avoidedDoseUgm3h in ug/m3-hours as a { low, mid, high } RANGE.
 */
function resolveInterventionMultipliers(
  flags: PlanInterventionFlags,
  hasPurifier: boolean,
): {
  mask: RangeNumber;
  seal: RangeNumber;
  pur: RangeNumber;
  cook: RangeNumber;
} {
  const unit: RangeNumber = { low: 1.0, mid: 1.0, high: 1.0 };
  const purifierMode = hasPurifier
    ? PURIFIER_RETENTION_FACTOR.hepa
    : PURIFIER_RETENTION_FACTOR.diy_cr_box;
  return {
    mask: flags.wearN95Outdoors ? MASK_PENETRATION.n95_ffp2 : MASK_PENETRATION.none,
    seal: flags.sealAndCloseAtPeak ? SEALING_REDUCTION_MULTIPLIER : unit,
    pur: flags.useDiyOrHepaPurifier ? purifierMode : unit,
    cook: flags.ventilateCookingAndSkipIncense ? COOKING_VENTILATION_RETENTION : unit,
  };
}

function computePlannedSlotDoses(
  slot: HourlyScheduleSlot,
  outdoorPm: number,
  infMid: number,
  cookingSourceBase: number,
  mult: ReturnType<typeof resolveInterventionMultipliers>,
): {
  extLow: number;
  extMid: number;
  extHigh: number;
  inLow: number;
  inMid: number;
  inHigh: number;
} {
  const outMins = clamp(slot.minutesOutdoors, 0, 60);
  const inMins = 60 - outMins;
  const act = ACTIVITY_FACTORS[slot.activity] ?? 1.0;
  const outCoeff = outdoorPm * (outMins / 60) * act;
  const inFrac = inMins / 60;
  const incense = slot.isIncenseHour ? INDOOR_SOURCE_UGM3.incense_or_coil_per_hour : 0;

  const indoorDose = (k: 'low' | 'mid' | 'high') => {
    const src = (slot.isCookingHour ? cookingSourceBase * mult.cook[k] : 0) + incense;
    return (outdoorPm * infMid * mult.seal[k] + src) * mult.pur[k] * inFrac;
  };

  return {
    extLow: outCoeff * mult.mask.low,
    extMid: outCoeff * mult.mask.mid,
    extHigh: outCoeff * mult.mask.high,
    inLow: indoorDose('low'),
    inMid: indoorDose('mid'),
    inHigh: indoorDose('high'),
  };
}

/** Computes the 24-hour baseline vs. planned PM2.5 exposure receipt from hourly forecast data. */
export function calculateExposureReceipt(
  profile: HouseholdProfile,
  hourlySeries: ForecastHour[],
  customSchedule?: HourlyScheduleSlot[],
  customFlags?: PlanInterventionFlags,
): ExposureReceipt {
  const validHours = hourlySeries.filter(
    (h) => Number.isFinite(h.pm25) && h.pm25 >= 0 && h.hour >= 0 && h.hour <= 23,
  );

  if (validHours.length === 0) {
    return {
      baselineDailyDoseUgm3h: 0,
      baselineAvg24hPm25: 0,
      plannedDailyDoseUgm3h: { low: 0, mid: 0, high: 0 },
      plannedAvg24hPm25: { low: 0, mid: 0, high: 0 },
      avoidedDoseUgm3h: { low: 0, mid: 0, high: 0 },
      percentReduction: { low: 0, mid: 0, high: 0 },
      whoGuideline24hUgm3: WHO_24H_PM25_GUIDELINE_UGM3,
      whoMultipleBaseline: 0,
      whoMultiplePlanned: { low: 0, mid: 0, high: 0 },
      hoursAnalyzed: 0,
      appliedInterventionIds: [],
      assumptionIds: ['who_2021_pm25'],
    };
  }

  const byHour = new Map<number, ForecastHour>();
  for (const h of validHours) {
    byHour.set(h.hour, h);
  }

  const baselineSchedule = customSchedule ?? buildBaselineSchedule(profile);
  const flags = customFlags ?? selectDefaultInterventions(profile);
  const plannedSchedule = buildPlannedSchedule(baselineSchedule, validHours, profile, flags);
  const infBase = getInfiltrationTriple(profile);
  const cookingSourceBase = INDOOR_SOURCE_UGM3[profile.cookingFuel] ?? INDOOR_SOURCE_UGM3.lpg;
  const mult = resolveInterventionMultipliers(flags, profile.hasPurifier);

  let baselineDose = 0;
  let plannedDoseLowReduction = 0;
  let plannedDoseMid = 0;
  let plannedDoseHighReduction = 0;
  let hoursAnalyzed = 0;

  for (const baseSlot of baselineSchedule) {
    const forecast = byHour.get(baseSlot.hour);
    if (!forecast) continue;
    hoursAnalyzed += 1;

    const outdoorPm = Math.max(0, forecast.pm25);
    const planSlot = plannedSchedule.find((s) => s.hour === baseSlot.hour) ?? baseSlot;

    const baseOutMins = clamp(baseSlot.minutesOutdoors, 0, 60);
    const baseInMins = 60 - baseOutMins;
    const baseActivity = ACTIVITY_FACTORS[baseSlot.activity] ?? 1.0;

    const baseIndoorSource =
      (baseSlot.isCookingHour ? cookingSourceBase : 0) +
      (baseSlot.isIncenseHour ? INDOOR_SOURCE_UGM3.incense_or_coil_per_hour : 0);

    const baseIndoorPm = outdoorPm * infBase.mid + baseIndoorSource;
    const baseHourDose =
      outdoorPm * (baseOutMins / 60) * baseActivity + baseIndoorPm * (baseInMins / 60);

    baselineDose += baseHourDose;

    const doses = computePlannedSlotDoses(
      planSlot,
      outdoorPm,
      infBase.mid,
      cookingSourceBase,
      mult,
    );
    plannedDoseLowReduction += doses.extLow + doses.inLow;
    plannedDoseMid += doses.extMid + doses.inMid;
    plannedDoseHighReduction += doses.extHigh + doses.inHigh;
  }

  const doseConservative = Math.min(baselineDose, plannedDoseLowReduction);
  const doseMid = Math.min(doseConservative, plannedDoseMid);
  const doseOptimistic = Math.min(doseMid, plannedDoseHighReduction);

  const avoidedLow = Math.max(0, baselineDose - doseConservative);
  const avoidedMid = Math.max(0, baselineDose - doseMid);
  const avoidedHigh = Math.max(0, baselineDose - doseOptimistic);

  const pctLow = baselineDose > 0 ? (avoidedLow / baselineDose) * 100 : 0;
  const pctMid = baselineDose > 0 ? (avoidedMid / baselineDose) * 100 : 0;
  const pctHigh = baselineDose > 0 ? (avoidedHigh / baselineDose) * 100 : 0;

  const divisor = Math.max(1, hoursAnalyzed);
  const baseAvg = baselineDose / divisor;
  const planAvgHighDose = doseConservative / divisor;
  const planAvgMid = doseMid / divisor;
  const planAvgLowDose = doseOptimistic / divisor;

  const appliedInterventionIds: string[] = [];
  if (flags.sealAndCloseAtPeak) appliedInterventionIds.push('close_windows_peak', 'seal_door_gaps');
  if (flags.shiftOutdoorToCleanerWindow) appliedInterventionIds.push('shift_outdoor_window');
  if (flags.ventilateCookingAndSkipIncense)
    appliedInterventionIds.push('cook_ventilated', 'skip_incense_coils');
  if (flags.wearN95Outdoors) appliedInterventionIds.push('n95_fit_check');
  if (flags.useDiyOrHepaPurifier) {
    appliedInterventionIds.push(profile.hasPurifier ? 'hepa_sizing' : 'diy_corsi_rosenthal');
  }

  const assumptionIds = [
    'who_2021_pm25',
    'infiltration_apartment_leaky',
    'sealing_windows',
    'activity_walk',
    'cooking_lpg',
  ];
  if (flags.wearN95Outdoors) assumptionIds.push('n95_real_world');
  if (flags.useDiyOrHepaPurifier) assumptionIds.push('filtration_hepa');

  return {
    baselineDailyDoseUgm3h: round1(baselineDose),
    baselineAvg24hPm25: round1(baseAvg),
    plannedDailyDoseUgm3h: {
      low: round1(doseOptimistic),
      mid: round1(doseMid),
      high: round1(doseConservative),
    },
    plannedAvg24hPm25: {
      low: round1(planAvgLowDose),
      mid: round1(planAvgMid),
      high: round1(planAvgHighDose),
    },
    avoidedDoseUgm3h: {
      low: round1(avoidedLow),
      mid: round1(avoidedMid),
      high: round1(avoidedHigh),
    },
    percentReduction: {
      low: Math.round(pctLow),
      mid: Math.round(pctMid),
      high: Math.round(pctHigh),
    },
    whoGuideline24hUgm3: WHO_24H_PM25_GUIDELINE_UGM3,
    whoMultipleBaseline: round1(baseAvg / WHO_24H_PM25_GUIDELINE_UGM3),
    whoMultiplePlanned: {
      low: round1(planAvgLowDose / WHO_24H_PM25_GUIDELINE_UGM3),
      mid: round1(planAvgMid / WHO_24H_PM25_GUIDELINE_UGM3),
      high: round1(planAvgHighDose / WHO_24H_PM25_GUIDELINE_UGM3),
    },
    hoursAnalyzed,
    appliedInterventionIds,
    assumptionIds,
  };
}

/**
 * Dual Ledger deterministic computation:
 * (1) Personal exposure avoided in ug/m3-hours (range) + secondary rough cigarette aid.
 * (2) Community grams PM2.5 avoided AND kg CO2 avoided = sum(action_count * per_action_factor),
 *     projected across N neighbours over D days with { low, mid, high } ranges.
 */
export function computeDualLedger(params: {
  receipt: ExposureReceipt | null;
  completedActionCount: number;
  totalPlanActions: number;
  communityActions: LedgerActionCount[];
  neighboursCount: number;
  days?: number;
}): DualLedgerResult {
  const days = Math.max(1, Math.min(365, params.days ?? 30));
  const neighbours = Math.max(1, Math.min(500, Math.round(params.neighboursCount)));
  const totalActions = Math.max(1, params.totalPlanActions);
  const completedRatio = Math.min(1, Math.max(0, params.completedActionCount / totalActions));

  const baseAvoided = params.receipt?.avoidedDoseUgm3h ?? { low: 0, mid: 0, high: 0 };
  const basePct = params.receipt?.percentReduction ?? { low: 0, mid: 0, high: 0 };

  const personalAvoided: RangeNumber = {
    low: round1(baseAvoided.low * completedRatio),
    mid: round1(baseAvoided.mid * completedRatio),
    high: round1(baseAvoided.high * completedRatio),
  };

  const personalPct: RangeNumber = {
    low: Math.round(basePct.low * completedRatio),
    mid: Math.round(basePct.mid * completedRatio),
    high: Math.round(basePct.high * completedRatio),
  };

  const signedPledgeActions = params.communityActions.reduce(
    (acc, item) => acc + (item.count > 0 ? 1 : 0),
    0,
  );
  const cleanAirScore = Math.min(
    100,
    Math.round(completedRatio * 70 + Math.min(3, signedPledgeActions) * 10),
  );

  let perHouseholdDayPmLow = 0;
  let perHouseholdDayPmMid = 0;
  let perHouseholdDayPmHigh = 0;

  let perHouseholdDayCo2Low = 0;
  let perHouseholdDayCo2Mid = 0;
  let perHouseholdDayCo2High = 0;

  let groupDayPmLow = 0;
  let groupDayPmMid = 0;
  let groupDayPmHigh = 0;

  let groupDayCo2Low = 0;
  let groupDayCo2Mid = 0;
  let groupDayCo2High = 0;

  const breakdown = params.communityActions.map((item) => {
    const factor = COMMUNITY_ACTION_FACTORS[item.actionKey];
    const safeCount = Math.max(0, item.count);

    const dailyPmLow = round2(safeCount * factor.pm25GramsPerDay.low);
    const dailyPmMid = round2(safeCount * factor.pm25GramsPerDay.mid);
    const dailyPmHigh = round2(safeCount * factor.pm25GramsPerDay.high);

    const dailyCo2Low = round2(safeCount * factor.co2KgPerDay.low);
    const dailyCo2Mid = round2(safeCount * factor.co2KgPerDay.mid);
    const dailyCo2High = round2(safeCount * factor.co2KgPerDay.high);

    groupDayPmLow += dailyPmLow;
    groupDayPmMid += dailyPmMid;
    groupDayPmHigh += dailyPmHigh;

    groupDayCo2Low += dailyCo2Low;
    groupDayCo2Mid += dailyCo2Mid;
    groupDayCo2High += dailyCo2High;

    if (safeCount > 0) {
      perHouseholdDayPmLow += factor.pm25GramsPerDay.low;
      perHouseholdDayPmMid += factor.pm25GramsPerDay.mid;
      perHouseholdDayPmHigh += factor.pm25GramsPerDay.high;

      perHouseholdDayCo2Low += factor.co2KgPerDay.low;
      perHouseholdDayCo2Mid += factor.co2KgPerDay.mid;
      perHouseholdDayCo2High += factor.co2KgPerDay.high;
    }

    return {
      actionKey: item.actionKey,
      label: factor.label,
      count: safeCount,
      dailyGrams: { low: dailyPmLow, mid: dailyPmMid, high: dailyPmHigh },
      dailyCo2Kg: { low: dailyCo2Low, mid: dailyCo2Mid, high: dailyCo2High },
      citation: factor.pm25GramsPerDay.source,
      verified: factor.pm25GramsPerDay.verified && factor.co2KgPerDay.verified,
    };
  });

  const scaledLowG = round2(perHouseholdDayPmLow * neighbours * days);
  const scaledMidG = round2(perHouseholdDayPmMid * neighbours * days);
  const scaledHighG = round2(perHouseholdDayPmHigh * neighbours * days);

  const scaledCo2LowKg = round2(perHouseholdDayCo2Low * neighbours * days);
  const scaledCo2MidKg = round2(perHouseholdDayCo2Mid * neighbours * days);
  const scaledCo2HighKg = round2(perHouseholdDayCo2High * neighbours * days);

  return {
    personal: {
      avoidedDoseUgm3h: personalAvoided,
      percentReduction: personalPct,
      completedRatio: round2(completedRatio),
      cleanAirScore,
      cigaretteAid: computeCigaretteEquivalentAid(personalAvoided),
    },
    communityDailyGrams: {
      low: round2(groupDayPmLow),
      mid: round2(groupDayPmMid),
      high: round2(groupDayPmHigh),
    },
    communityDailyCo2Kg: {
      low: round2(groupDayCo2Low),
      mid: round2(groupDayCo2Mid),
      high: round2(groupDayCo2High),
    },
    communityScaled30DaysGrams: {
      low: scaledLowG,
      mid: scaledMidG,
      high: scaledHighG,
    },
    communityScaled30DaysKg: {
      low: round2(scaledLowG / 1000),
      mid: round2(scaledMidG / 1000),
      high: round2(scaledHighG / 1000),
    },
    communityScaled30DaysCo2Kg: {
      low: scaledCo2LowKg,
      mid: scaledCo2MidKg,
      high: scaledCo2HighKg,
    },
    neighboursCount: neighbours,
    days,
    breakdown,
    communicationAidNote:
      'Community grams PM2.5 and kg CO2 use per-action illustrative planning factors × pledge counts (low/mid/high ranges). Inspect every factor in Assumptions.',
  };
}

type AqiBreakpoint = readonly [cLow: number, cHigh: number, iLow: number, iHigh: number];
type LevelKey = 'good' | 'moderate' | 'sensitive' | 'unhealthy' | 'very_unhealthy' | 'hazardous';

const US_PM25_BREAKPOINTS: ReadonlyArray<AqiBreakpoint> = [
  [0.0, 9.0, 0, 50],
  [9.1, 35.4, 51, 100],
  [35.5, 55.4, 101, 150],
  [55.5, 125.4, 151, 200],
  [125.5, 225.4, 201, 300],
  [225.5, 325.4, 301, 400],
  [325.5, 500.4, 401, 500],
] as const;

const INDIA_PM25_BREAKPOINTS: ReadonlyArray<AqiBreakpoint> = [
  [0, 30, 0, 50],
  [30, 60, 51, 100],
  [60, 90, 101, 200],
  [90, 120, 201, 300],
  [120, 250, 301, 400],
  [250, 380, 401, 500],
] as const;

function interpolateAqiFromBreakpoints(
  pm25: number,
  breakpoints: ReadonlyArray<AqiBreakpoint>,
  overflowBase: number,
  overflowSlope: number,
  truncateToTenth: boolean,
): number {
  const scaled = pm25 * 10;
  const c = Math.max(0, (truncateToTenth ? Math.floor(scaled) : Math.round(scaled)) / 10);
  for (const [cLow, cHigh, iLow, iHigh] of breakpoints) {
    if (c <= cHigh) {
      return Math.round(((iHigh - iLow) / (cHigh - cLow)) * (c - cLow) + iLow);
    }
  }
  return Math.min(999, Math.round(500 + (c - overflowBase) * overflowSlope));
}

function matchUpperBound<T>(
  value: number,
  bands: ReadonlyArray<readonly [number, T]>,
  fallback: T,
): T {
  for (const [upperBound, label] of bands) {
    if (value <= upperBound) return label;
  }
  return fallback;
}

const INDIA_AQI_LEVEL_BANDS: ReadonlyArray<readonly [number, LevelKey]> = [
  [50, 'good'],
  [100, 'moderate'],
  [200, 'sensitive'],
  [300, 'unhealthy'],
  [400, 'very_unhealthy'],
] as const;

const INDIA_AQI_LABEL_BANDS: ReadonlyArray<readonly [number, string]> = [
  [50, 'Good'],
  [100, 'Satisfactory'],
  [200, 'Moderate'],
  [300, 'Poor'],
  [400, 'Very Poor'],
] as const;

const US_AQI_LEVEL_BANDS: ReadonlyArray<readonly [number, LevelKey]> = [
  [50, 'good'],
  [100, 'moderate'],
  [150, 'sensitive'],
  [200, 'unhealthy'],
  [300, 'very_unhealthy'],
] as const;

/**
 * Convert PM2.5 (ug/m3) to US EPA AQI using piecewise linear breakpoints.
 */
export function pm25ToUsAqi(pm25: number): number {
  return interpolateAqiFromBreakpoints(pm25, US_PM25_BREAKPOINTS, 500.4, 0.5, true);
}

/**
 * Convert PM2.5 (ug/m3) to India CPCB National Air Quality Index (NAQI).
 * Breakpoints: 0-30 Good, 31-60 Satisfactory, 61-90 Moderate, 91-120 Poor, 121-250 Very Poor, >250 Severe.
 */
export function pm25ToIndiaAqi(pm25: number): number {
  return interpolateAqiFromBreakpoints(pm25, INDIA_PM25_BREAKPOINTS, 380, 99 / 130, false);
}

/** Maps an India CPCB NAQI integer value onto a unified `AqiLevel` severity key. */
export function indiaAqiToLevel(indiaAqi: number): LevelKey {
  return matchUpperBound(indiaAqi, INDIA_AQI_LEVEL_BANDS, 'hazardous');
}

/** Maps an India CPCB NAQI integer value onto its official CPCB category label. */
export function indiaAqiCategoryLabel(indiaAqi: number): string {
  return matchUpperBound(indiaAqi, INDIA_AQI_LABEL_BANDS, 'Severe');
}

/** Maps a US EPA AQI integer value onto a unified `AqiLevel` severity key. */
export function aqiToLevel(aqi: number): LevelKey {
  return matchUpperBound(aqi, US_AQI_LEVEL_BANDS, 'hazardous');
}

/** Attribution bucket assigned to each dot slice in `ExposureBudgetWidget`. */
export type ExposureBudgetSource = 'outdoor' | 'commute' | 'indoor' | 'unused';

/** Single dot cell inside the WHO 24-hour exposure dot-matrix budget grid. */
export interface ExposureBudgetDot {
  index: number;
  source: ExposureBudgetSource;
  sliceLabel: string;
}

/** Deterministic daily WHO PM2.5 budget breakdown powering `ExposureBudgetWidget`. */
export interface ExposureBudgetBreakdown {
  dailyBudgetUgm3h: number;
  budgetVerified: boolean;
  budgetSource: string;
  consumedRange: RangeNumber;
  percentUsedRange: RangeNumber;
  bySource: {
    outdoor: RangeNumber;
    commute: RangeNumber;
    indoor: RangeNumber;
  };
  totalDots: number;
  filledDotsCount: number;
  dotsBySource: {
    outdoor: number;
    commute: number;
    indoor: number;
    unused: number;
  };
  dots: ExposureBudgetDot[];
}

/**
 * Deterministic daily exposure budget breakdown wired directly to WHO_24H_PM25_GUIDELINE
 * (15 ug/m3 x 24h = 360 ug/m3-hours) and the same hourly infiltration/activity math as
 * calculateExposureReceipt. Splits daily planned exposure into outdoor, commute, and indoor
 * ranges and maps share of daily budget onto a fixed dot-matrix grid (default 48 dots = 30-min slices).
 */
export function calculateExposureBudgetBreakdown(
  profile: HouseholdProfile,
  hourlySeries: ForecastHour[],
  customFlags?: PlanInterventionFlags,
  totalDots = 48,
): ExposureBudgetBreakdown {
  const dailyBudgetUgm3h = round1(WHO_24H_PM25_GUIDELINE.mid * 24);
  const safeDots = Math.max(12, Math.min(96, Math.round(totalDots)));
  const validHours = hourlySeries.filter(
    (h) => Number.isFinite(h.pm25) && h.pm25 >= 0 && h.hour >= 0 && h.hour <= 23,
  );

  const emptyRange: RangeNumber = { low: 0, mid: 0, high: 0 };

  if (validHours.length === 0) {
    return {
      dailyBudgetUgm3h,
      budgetVerified: WHO_24H_PM25_GUIDELINE.verified,
      budgetSource: WHO_24H_PM25_GUIDELINE.source,
      consumedRange: { ...emptyRange },
      percentUsedRange: { ...emptyRange },
      bySource: {
        outdoor: { ...emptyRange },
        commute: { ...emptyRange },
        indoor: { ...emptyRange },
      },
      totalDots: safeDots,
      filledDotsCount: 0,
      dotsBySource: { outdoor: 0, commute: 0, indoor: 0, unused: safeDots },
      dots: Array.from({ length: safeDots }, (_, idx) => ({
        index: idx,
        source: 'unused' as const,
        sliceLabel: `Slice ${idx + 1} of ${safeDots}: unused`,
      })),
    };
  }

  const byHour = new Map<number, ForecastHour>();
  for (const h of validHours) byHour.set(h.hour, h);

  const baselineSchedule = buildBaselineSchedule(profile);
  const flags = customFlags ?? selectDefaultInterventions(profile);
  const plannedSchedule = buildPlannedSchedule(baselineSchedule, validHours, profile, flags);
  const infBase = getInfiltrationTriple(profile);
  const cookingSourceBase = INDOOR_SOURCE_UGM3[profile.cookingFuel] ?? INDOOR_SOURCE_UGM3.lpg;
  const mult = resolveInterventionMultipliers(flags, profile.hasPurifier);
  const schoolHour = profile.schoolRunHour ?? 8;

  let outLow = 0,
    outMid = 0,
    outHigh = 0;
  let comLow = 0,
    comMid = 0,
    comHigh = 0;
  let inLow = 0,
    inMid = 0,
    inHigh = 0;

  for (const slot of plannedSchedule) {
    const forecast = byHour.get(slot.hour);
    if (!forecast) continue;
    const outdoorPm = Math.max(0, forecast.pm25);
    const d = computePlannedSlotDoses(slot, outdoorPm, infBase.mid, cookingSourceBase, mult);

    // Note: in MASK_PENETRATION / SEALING / PURIFIER, .high is optimistic (lowest dose) and .low is conservative (highest dose)
    const isCommuteSlot = !profile.outdoorWork && (slot.hour === schoolHour || slot.hour === 18);
    if (isCommuteSlot) {
      comLow += d.extHigh;
      comMid += d.extMid;
      comHigh += d.extLow;
    } else {
      outLow += d.extHigh;
      outMid += d.extMid;
      outHigh += d.extLow;
    }

    inLow += d.inHigh;
    inMid += d.inMid;
    inHigh += d.inLow;
  }

  const consumedRange: RangeNumber = {
    low: round1(outLow + comLow + inLow),
    mid: round1(outMid + comMid + inMid),
    high: round1(outHigh + comHigh + inHigh),
  };

  const percentUsedRange: RangeNumber = {
    low: Math.round((consumedRange.low / dailyBudgetUgm3h) * 100),
    mid: Math.round((consumedRange.mid / dailyBudgetUgm3h) * 100),
    high: Math.round((consumedRange.high / dailyBudgetUgm3h) * 100),
  };

  // Fill dots proportionally to mid consumed exposure vs daily budget (capped at totalDots)
  const budgetFillFraction = Math.min(1, Math.max(0, consumedRange.mid / dailyBudgetUgm3h));
  const filledDotsCount =
    consumedRange.mid > 0
      ? Math.max(1, Math.min(safeDots, Math.round(budgetFillFraction * safeDots)))
      : 0;

  const totalMid = Math.max(0.0001, consumedRange.mid);
  let outdoorDots = filledDotsCount > 0 ? Math.round((outMid / totalMid) * filledDotsCount) : 0;
  let commuteDots = filledDotsCount > 0 ? Math.round((comMid / totalMid) * filledDotsCount) : 0;
  let indoorDots = Math.max(0, filledDotsCount - outdoorDots - commuteDots);

  // Ensure sum of source dots === filledDotsCount exactly
  if (outdoorDots + commuteDots + indoorDots > filledDotsCount) {
    const excess = outdoorDots + commuteDots + indoorDots - filledDotsCount;
    if (outdoorDots >= excess) outdoorDots -= excess;
    else commuteDots = Math.max(0, commuteDots - excess);
    indoorDots = Math.max(0, filledDotsCount - outdoorDots - commuteDots);
  }
  const unusedDots = Math.max(0, safeDots - filledDotsCount);

  const dots: ExposureBudgetDot[] = [];
  const pushSource = (source: ExposureBudgetSource, count: number) => {
    for (let i = 0; i < count; i++) {
      const idx = dots.length;
      dots.push({
        index: idx,
        source,
        sliceLabel: `Slice ${idx + 1} of ${safeDots}: ${source}`,
      });
    }
  };
  pushSource('outdoor', outdoorDots);
  pushSource('commute', commuteDots);
  pushSource('indoor', indoorDots);
  pushSource('unused', unusedDots);

  return {
    dailyBudgetUgm3h,
    budgetVerified: WHO_24H_PM25_GUIDELINE.verified,
    budgetSource: WHO_24H_PM25_GUIDELINE.source,
    consumedRange,
    percentUsedRange,
    bySource: {
      outdoor: { low: round1(outLow), mid: round1(outMid), high: round1(outHigh) },
      commute: { low: round1(comLow), mid: round1(comMid), high: round1(comHigh) },
      indoor: { low: round1(inLow), mid: round1(inMid), high: round1(inHigh) },
    },
    totalDots: safeDots,
    filledDotsCount,
    dotsBySource: {
      outdoor: outdoorDots,
      commute: commuteDots,
      indoor: indoorDots,
      unused: unusedDots,
    },
    dots,
  };
}
