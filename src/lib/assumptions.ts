/**
 * Single source of truth for all AirAlly scientific & engineering constants.
 *
 * Every constant follows the strict schema:
 *   { low, mid, high, source, verified }
 *
 * Honesty rule:
 * - verified = true ONLY for well-established public reference values we are certain of
 *   (e.g., WHO 2021 24h PM2.5 guideline = 15 ug/m3).
 * - verified = false for composite, regional, or planning-scale approximations.
 *   In the UI, every verified = false factor is explicitly labelled "Illustrative".
 *   No citations are ever fabricated.
 */

export interface AssumptionConstant {
  low: number;
  mid: number;
  high: number;
  source: string;
  verified: boolean;
}

export interface AssumptionDisplayRow {
  id: string;
  category:
    | 'guideline'
    | 'infiltration'
    | 'activity'
    | 'indoor_source'
    | 'intervention'
    | 'emission'
    | 'communication_aid'
    | 'transport';
  label: string;
  unit: string;
  low: number;
  mid: number;
  high: number;
  source: string;
  verified: boolean;
  note: string;
}

export interface UnitAssumptionConstant extends AssumptionConstant {
  unit: string;
}

export type TransportMode =
  | 'walk'
  | 'cycle'
  | 'two_wheeler'
  | 'car'
  | 'bus'
  | 'metro'
  | 'carpool';

export interface TransportModeFactorSet {
  label: string;
  shortCode: string;
  symbol: string;
  isZeroCostDefault: boolean;
  exposureFactor: UnitAssumptionConstant;
  co2GramsPerKm: UnitAssumptionConstant;
  pm25GramsPerKm: UnitAssumptionConstant;
  speedKmh: UnitAssumptionConstant;
  defaultFareInrPerKm: UnitAssumptionConstant;
  baseFareInr: number;
}

/**
 * WHO Global Air Quality Guidelines (2021):
 * 24-hour mean PM2.5 guideline = 15 ug/m3 (annual mean = 5 ug/m3).
 */
export const WHO_24H_PM25_GUIDELINE: AssumptionConstant = {
  low: 15,
  mid: 15,
  high: 15,
  source: 'World Health Organization (2021), WHO Global Air Quality Guidelines (24-hour PM2.5 = 15 µg/m³).',
  verified: true,
};

export const WHO_24H_PM25_GUIDELINE_UGM3 = WHO_24H_PM25_GUIDELINE.mid;

/**
 * Secondary communication aid: rough cigarette equivalence for PM2.5 exposure.
 * Commonly cited rule-of-thumb from Berkeley Earth: ~22 ug/m3 over 24h (~528 ug/m3-hours) ≈ 1 cigarette.
 * Marked verified = false so the UI always labels it an illustrative rough communication aid
 * and displays the formula explicitly in the Assumptions modal.
 */
export const CIGARETTE_EQUIVALENT_UGM3H: AssumptionConstant = {
  low: 480, // ~20 ug/m3 x 24h
  mid: 528, // ~22 ug/m3 x 24h (Berkeley Earth rule-of-thumb)
  high: 576, // ~24 ug/m3 x 24h
  source: 'Berkeley Earth rough communication rule-of-thumb (~22 µg/m³ for 24h = 528 µg/m³-hours ≈ 1 cigarette). Not a clinical toxicity equivalence.',
  verified: false,
};

/**
 * Outdoor-to-indoor PM2.5 infiltration ratios (Finf) for residential building envelopes.
 * Values are composite urban planning ranges spanning sealed apartments to leaky/kutcha dwellings.
 */
export const INFILTRATION_FACTORS: Record<
  'apartment_sealed' | 'apartment_leaky' | 'house_sealed' | 'house_leaky' | 'kutcha_sealed' | 'kutcha_leaky',
  AssumptionConstant
> = {
  apartment_sealed: {
    low: 0.42,
    mid: 0.52,
    high: 0.62,
    source: 'Illustrative residential infiltration range for weather-stripped concrete apartments (closed windows).',
    verified: false,
  },
  apartment_leaky: {
    low: 0.62,
    mid: 0.74,
    high: 0.85,
    source: 'Illustrative residential infiltration range for unsealed urban apartments with window/door gaps.',
    verified: false,
  },
  house_sealed: {
    low: 0.48,
    mid: 0.58,
    high: 0.68,
    source: 'Illustrative residential infiltration range for sealed independent masonry homes.',
    verified: false,
  },
  house_leaky: {
    low: 0.68,
    mid: 0.78,
    high: 0.88,
    source: 'Illustrative residential infiltration range for naturally ventilated independent homes.',
    verified: false,
  },
  kutcha_sealed: {
    low: 0.72,
    mid: 0.82,
    high: 0.9,
    source: 'Illustrative high-permeability dwelling infiltration range with curtain/cloth draft barriers.',
    verified: false,
  },
  kutcha_leaky: {
    low: 0.8,
    mid: 0.88,
    high: 0.95,
    source: 'Illustrative open-envelope dwelling infiltration range during winter inversions.',
    verified: false,
  },
};

/**
 * Multiplier applied to outdoor-to-indoor infiltration when closing windows & sealing door gaps during peak hours.
 */
export const SEALING_REDUCTION_MULTIPLIER: AssumptionConstant = {
  low: 0.88, // conservative: 12% infiltration cut
  mid: 0.78, // mid: 22% infiltration cut
  high: 0.68, // optimistic: 32% infiltration cut
  source: 'Illustrative building-envelope draft reduction factor (closing windows & sealing door gaps during peak hours).',
  verified: false,
};

/**
 * Remaining indoor PM2.5 fraction when operating a room-sized HEPA purifier or DIY box-fan filter.
 */
export const PURIFIER_RETENTION_FACTOR: Record<'hepa' | 'diy_cr_box', AssumptionConstant> = {
  hepa: {
    low: 0.52, // conservative: 48% indoor PM2.5 reduction
    mid: 0.4, // mid: 60% reduction
    high: 0.28, // optimistic: 72% reduction
    source: 'Illustrative single-room portable HEPA filtration range assuming closed doors and matched room CADR.',
    verified: false,
  },
  diy_cr_box: {
    low: 0.58, // conservative: 42% indoor PM2.5 reduction
    mid: 0.45, // mid: 55% reduction
    high: 0.34, // optimistic: 66% reduction
    source: 'Illustrative DIY box-fan MERV-13 / Corsi-Rosenthal single-room filtration range in a closed bedroom.',
    verified: false,
  },
};

/**
 * Cooking ventilation retention factor (fraction of cooking PM2.5 spike remaining after exhaust/lid/door isolation).
 */
export const COOKING_VENTILATION_RETENTION: AssumptionConstant = {
  low: 0.6, // conservative: 40% reduction
  mid: 0.48, // mid: 52% reduction
  high: 0.35, // optimistic: 65% reduction
  source: 'Illustrative kitchen exhaust + pot-lid + closed-door isolation factor.',
  verified: false,
};

/**
 * Relative inhalation rate multipliers vs resting indoors (~1.0x).
 */
export const ACTIVITY_FACTOR_CONSTANTS: Record<
  'resting_indoor' | 'car_or_bus_commute' | 'two_wheeler_commute' | 'walking_commute' | 'cycling_or_outdoor_work',
  AssumptionConstant
> = {
  resting_indoor: {
    low: 1.0,
    mid: 1.0,
    high: 1.0,
    source: 'Baseline resting indoor breathing rate (1.0x reference).',
    verified: true,
  },
  car_or_bus_commute: {
    low: 1.05,
    mid: 1.15,
    high: 1.25,
    source: 'Illustrative seated transit breathing multiplier relative to indoor rest.',
    verified: false,
  },
  two_wheeler_commute: {
    low: 1.2,
    mid: 1.35,
    high: 1.5,
    source: 'Illustrative two-wheeler breathing & roadside near-exhaust exposure multiplier.',
    verified: false,
  },
  walking_commute: {
    low: 1.45,
    mid: 1.65,
    high: 1.85,
    source: 'Illustrative brisk walking minute-ventilation multiplier relative to rest.',
    verified: false,
  },
  cycling_or_outdoor_work: {
    low: 1.8,
    mid: 2.15,
    high: 2.5,
    source: 'Illustrative moderate-to-vigorous outdoor exertion ventilation multiplier.',
    verified: false,
  },
};

export const ACTIVITY_FACTORS = {
  resting_indoor: ACTIVITY_FACTOR_CONSTANTS.resting_indoor.mid,
  car_or_bus_commute: ACTIVITY_FACTOR_CONSTANTS.car_or_bus_commute.mid,
  two_wheeler_commute: ACTIVITY_FACTOR_CONSTANTS.two_wheeler_commute.mid,
  walking_commute: ACTIVITY_FACTOR_CONSTANTS.walking_commute.mid,
  cycling_or_outdoor_work: ACTIVITY_FACTOR_CONSTANTS.cycling_or_outdoor_work.mid,
} as const;

/**
 * Mask penetration factors (fraction of ambient PM2.5 still inhaled outdoors accounting for real-world fit).
 */
export const MASK_PENETRATION: Record<'none' | 'cloth' | 'n95_ffp2', AssumptionConstant> = {
  none: {
    low: 1.0,
    mid: 1.0,
    high: 1.0,
    source: 'No respiratory filtration worn (100% ambient penetration).',
    verified: true,
  },
  cloth: {
    low: 0.85,
    mid: 0.75,
    high: 0.65,
    source: 'Illustrative cloth mask PM2.5 penetration range (limited 15–35% reduction due to weave and gaps).',
    verified: false,
  },
  n95_ffp2: {
    low: 0.35, // conservative real-world fit: 65% reduction
    mid: 0.22, // mid real-world fit: 78% reduction
    high: 0.12, // tight seal: 88% reduction
    source: 'Illustrative real-world N95/FFP2 penetration accounting for facial-seal leakage (lower than 95% lab filter rating).',
    verified: false,
  },
};

/**
 * Indoor PM2.5 source additions (ug/m3 averaged during active cooking or burning hours).
 */
export const INDOOR_SOURCE_CONSTANTS: Record<
  'induction' | 'lpg' | 'kerosene' | 'biomass' | 'incense_or_coil_per_hour',
  AssumptionConstant
> = {
  induction: {
    low: 2,
    mid: 4,
    high: 8,
    source: 'Illustrative cooking-aerosol PM2.5 addition from electric/induction cooking (oil fumes only).',
    verified: false,
  },
  lpg: {
    low: 18,
    mid: 28,
    high: 42,
    source: 'Illustrative indoor PM2.5 cooking-hour addition for unvented LPG gas stove cooking.',
    verified: false,
  },
  kerosene: {
    low: 65,
    mid: 95,
    high: 135,
    source: 'Illustrative indoor PM2.5 cooking-hour addition for kerosene stove use.',
    verified: false,
  },
  biomass: {
    low: 160,
    mid: 240,
    high: 340,
    source: 'Illustrative indoor PM2.5 cooking-hour addition for solid biomass/wood/chulha smoke.',
    verified: false,
  },
  incense_or_coil_per_hour: {
    low: 25,
    mid: 45,
    high: 75,
    source: 'Illustrative hourly indoor PM2.5 addition from burning mosquito coils or incense in a closed room.',
    verified: false,
  },
};

export const INDOOR_SOURCE_UGM3 = {
  induction: INDOOR_SOURCE_CONSTANTS.induction.mid,
  lpg: INDOOR_SOURCE_CONSTANTS.lpg.mid,
  kerosene: INDOOR_SOURCE_CONSTANTS.kerosene.mid,
  biomass: INDOOR_SOURCE_CONSTANTS.biomass.mid,
  incense_or_coil_per_hour: INDOOR_SOURCE_CONSTANTS.incense_or_coil_per_hour.mid,
} as const;

export interface CommunityActionFactor {
  label: string;
  pm25GramsPerDay: AssumptionConstant;
  co2KgPerDay: AssumptionConstant;
}

/**
 * Per-action community emission factors per household-day:
 * - pm25GramsPerDay: grams of PM2.5 avoided per household-day
 * - co2KgPerDay: kilograms of CO2e avoided per household-day
 *
 * Every factor uses { low, mid, high, source, verified } and is marked verified = false
 * ("Illustrative") so users see honest planning ranges without fabricated precision.
 */
export const COMMUNITY_ACTION_FACTORS: Record<
  'no_waste_burning' | 'transit_over_twowheeler' | 'clean_cooking_swap' | 'carpool_no_idle' | 'skip_incense_coils',
  CommunityActionFactor
> = {
  no_waste_burning: {
    label: 'Avoid open waste or leaf burning',
    pm25GramsPerDay: {
      low: 8.0,
      mid: 15.0,
      high: 26.0,
      source: 'Illustrative residential open waste/leaf burning PM2.5 factor (~1–2.5 kg dry waste avoided per household-day).',
      verified: false,
    },
    co2KgPerDay: {
      low: 1.2,
      mid: 2.2,
      high: 3.6,
      source: 'Illustrative CO2 avoided from preventing open municipal/leaf burning (~1.5 kg CO2/kg dry biomass/waste).',
      verified: false,
    },
  },
  transit_over_twowheeler: {
    label: 'Take bus, metro, or walk instead of two-wheeler',
    pm25GramsPerDay: {
      low: 0.12,
      mid: 0.22,
      high: 0.38,
      source: 'Illustrative urban two-wheeler exhaust + road dust PM2.5 factor (~10 km round trip replaced).',
      verified: false,
    },
    co2KgPerDay: {
      low: 0.35,
      mid: 0.55,
      high: 0.85,
      source: 'Illustrative CO2 avoided by shifting a ~10 km two-wheeler commute to public transit or walking.',
      verified: false,
    },
  },
  clean_cooking_swap: {
    label: 'Cook with LPG or induction instead of biomass/wood',
    pm25GramsPerDay: {
      low: 10.5,
      mid: 18.0,
      high: 29.0,
      source: 'Illustrative household solid-fuel to clean-cooking PM2.5 avoidance range per household-day.',
      verified: false,
    },
    co2KgPerDay: {
      low: 1.8,
      mid: 3.1,
      high: 4.8,
      source: 'Illustrative daily CO2e avoided when replacing non-renewable fuelwood/biomass with efficient LPG/electric cooking.',
      verified: false,
    },
  },
  carpool_no_idle: {
    label: 'Carpool & cut engine idling at school/traffic stops',
    pm25GramsPerDay: {
      low: 0.16,
      mid: 0.3,
      high: 0.48,
      source: 'Illustrative shared-trip passenger car PM2.5 + brake/road dust factor (~12 km shared trip).',
      verified: false,
    },
    co2KgPerDay: {
      low: 1.1,
      mid: 1.9,
      high: 2.9,
      source: 'Illustrative CO2 saved by carpooling ~12 km and eliminating ~10 min of school-gate idling.',
      verified: false,
    },
  },
  skip_incense_coils: {
    label: 'Skip incense sticks & mosquito coils on severe smog days',
    pm25GramsPerDay: {
      low: 0.06,
      mid: 0.14,
      high: 0.24,
      source: 'Illustrative fine particulate mass avoided by skipping 1 mosquito coil + 2 incense sticks indoors.',
      verified: false,
    },
    co2KgPerDay: {
      low: 0.02,
      mid: 0.05,
      high: 0.09,
      source: 'Illustrative CO2 from avoiding small indoor smouldering biomass sticks/coils.',
      verified: false,
    },
  },
};

export type CommunityActionKey = keyof typeof COMMUNITY_ACTION_FACTORS;

/**
 * Legacy-compatible flattened PM2.5 emission map derived directly from COMMUNITY_ACTION_FACTORS.
 */
export const COMMUNITY_EMISSION_FACTORS_G = {
  no_waste_burning: {
    label: COMMUNITY_ACTION_FACTORS.no_waste_burning.label,
    ...COMMUNITY_ACTION_FACTORS.no_waste_burning.pm25GramsPerDay,
    citation: COMMUNITY_ACTION_FACTORS.no_waste_burning.pm25GramsPerDay.source,
  },
  transit_over_twowheeler: {
    label: COMMUNITY_ACTION_FACTORS.transit_over_twowheeler.label,
    ...COMMUNITY_ACTION_FACTORS.transit_over_twowheeler.pm25GramsPerDay,
    citation: COMMUNITY_ACTION_FACTORS.transit_over_twowheeler.pm25GramsPerDay.source,
  },
  clean_cooking_swap: {
    label: COMMUNITY_ACTION_FACTORS.clean_cooking_swap.label,
    ...COMMUNITY_ACTION_FACTORS.clean_cooking_swap.pm25GramsPerDay,
    citation: COMMUNITY_ACTION_FACTORS.clean_cooking_swap.pm25GramsPerDay.source,
  },
  carpool_no_idle: {
    label: COMMUNITY_ACTION_FACTORS.carpool_no_idle.label,
    ...COMMUNITY_ACTION_FACTORS.carpool_no_idle.pm25GramsPerDay,
    citation: COMMUNITY_ACTION_FACTORS.carpool_no_idle.pm25GramsPerDay.source,
  },
  skip_incense_coils: {
    label: COMMUNITY_ACTION_FACTORS.skip_incense_coils.label,
    ...COMMUNITY_ACTION_FACTORS.skip_incense_coils.pm25GramsPerDay,
    citation: COMMUNITY_ACTION_FACTORS.skip_incense_coils.pm25GramsPerDay.source,
  },
} as const;

export const ASSUMPTION_ROWS: AssumptionDisplayRow[] = [
  {
    id: 'who_2021_pm25',
    category: 'guideline',
    label: 'WHO 24-hour PM2.5 Guideline',
    unit: 'µg/m³',
    ...WHO_24H_PM25_GUIDELINE,
    note: '24-hour mean benchmark (annual guideline is 5 µg/m³).',
  },
  {
    id: 'cigarette_aid',
    category: 'communication_aid',
    label: 'Cigarette Equivalent (Rough Communication Aid)',
    unit: 'µg/m³·h per cigarette',
    ...CIGARETTE_EQUIVALENT_UGM3H,
    note: 'Formula: cigarettes_rough = exposure_avoided_ug_m3_hours ÷ 528 (22 µg/m³ × 24h). Rough analogy only, not a medical equivalence.',
  },
  {
    id: 'infiltration_apartment_leaky',
    category: 'infiltration',
    label: 'Outdoor-to-Indoor Infiltration (Leaky Apartment)',
    unit: 'ratio',
    ...INFILTRATION_FACTORS.apartment_leaky,
    note: 'Ranges from 0.42 (sealed apartment) up to 0.95 (kutcha/leaky envelope).',
  },
  {
    id: 'sealing_windows',
    category: 'intervention',
    label: 'Window Closing & Gap Sealing Multiplier',
    unit: '× Finf',
    ...SEALING_REDUCTION_MULTIPLIER,
    note: '0.88–0.68 multiplier corresponds to 12%–32% lower outdoor PM2.5 infiltration during peak hours.',
  },
  {
    id: 'n95_real_world',
    category: 'intervention',
    label: 'Well-Fitted N95/FFP2 Penetration',
    unit: 'fraction inhaled',
    ...MASK_PENETRATION.n95_ffp2,
    note: 'Real-world 65%–88% cut (penetration 0.35–0.12) accounting for facial seal leaks; cloth is only 15%–35%.',
  },
  {
    id: 'filtration_hepa',
    category: 'intervention',
    label: 'Room HEPA / DIY Box-Fan Retention',
    unit: 'fraction remaining',
    ...PURIFIER_RETENTION_FACTOR.hepa,
    note: 'HEPA: 48%–72% indoor PM2.5 drop; DIY Corsi-Rosenthal box: 42%–66% drop in a closed room.',
  },
  {
    id: 'cooking_lpg',
    category: 'indoor_source',
    label: 'Unvented LPG Cooking Addition',
    unit: 'µg/m³',
    ...INDOOR_SOURCE_CONSTANTS.lpg,
    note: 'Induction ~4 µg/m³; LPG ~28 µg/m³; Kerosene ~95 µg/m³; Biomass ~240 µg/m³ during cooking hours.',
  },
  {
    id: 'activity_walk',
    category: 'activity',
    label: 'Outdoor Walking / Exertion Multiplier',
    unit: '× rest',
    ...ACTIVITY_FACTOR_CONSTANTS.walking_commute,
    note: 'Higher minute ventilation increases inhaled dose per outdoor minute (up to ~2.15× for cycling/outdoor work).',
  },
  {
    id: 'community_pm25_waste',
    category: 'emission',
    label: 'Community Action: No Open Waste Burning (PM2.5)',
    unit: 'g PM2.5 / day',
    ...COMMUNITY_ACTION_FACTORS.no_waste_burning.pm25GramsPerDay,
    note: 'Multiplied by pledge counts & days in impactEngine.ts to produce low/mid/high community totals.',
  },
  {
    id: 'community_co2_waste',
    category: 'emission',
    label: 'Community Action: No Open Waste Burning (CO₂)',
    unit: 'kg CO₂ / day',
    ...COMMUNITY_ACTION_FACTORS.no_waste_burning.co2KgPerDay,
    note: 'Combined with transit, carpooling, clean-cooking, and incense-skip CO₂ factors across pledges.',
  },
];

/**
 * Clean-Air Route Planner + What-If Simulator transport mode constants.
 * Every constant carries { low, mid, high, unit, source, verified }.
 * Regional/urban approximations are explicitly marked verified = false ("Illustrative" in UI).
 */
export const TRANSPORT_MODE_ASSUMPTIONS: Record<TransportMode, TransportModeFactorSet> = {
  walk: {
    label: 'Walk',
    shortCode: 'WLK',
    symbol: '🚶',
    isZeroCostDefault: true,
    exposureFactor: {
      low: 1.25,
      mid: 1.5,
      high: 1.8,
      unit: '× ambient PM2.5',
      source: 'Illustrative urban walking minute-ventilation exposure multiplier (unfiltered ambient air).',
      verified: false,
    },
    co2GramsPerKm: {
      low: 0,
      mid: 0,
      high: 0,
      unit: 'g CO₂ / passenger-km',
      source: 'Zero tailpipe emissions.',
      verified: true,
    },
    pm25GramsPerKm: {
      low: 0,
      mid: 0,
      high: 0,
      unit: 'g PM2.5 / passenger-km',
      source: 'Zero tailpipe or brake/tyre emissions.',
      verified: true,
    },
    speedKmh: {
      low: 3.8,
      mid: 4.5,
      high: 5.2,
      unit: 'km/h',
      source: 'Illustrative urban walking pace including crossings.',
      verified: false,
    },
    defaultFareInrPerKm: {
      low: 0,
      mid: 0,
      high: 0,
      unit: '₹ / km',
      source: 'Zero direct fare.',
      verified: true,
    },
    baseFareInr: 0,
  },
  cycle: {
    label: 'Cycle',
    shortCode: 'CYC',
    symbol: '🚲',
    isZeroCostDefault: true,
    exposureFactor: {
      low: 1.65,
      mid: 2.05,
      high: 2.5,
      unit: '× ambient PM2.5',
      source: 'Illustrative urban cycling ventilation multiplier (higher breathing rate near roadside).',
      verified: false,
    },
    co2GramsPerKm: {
      low: 0,
      mid: 0,
      high: 0,
      unit: 'g CO₂ / passenger-km',
      source: 'Zero tailpipe emissions.',
      verified: true,
    },
    pm25GramsPerKm: {
      low: 0,
      mid: 0,
      high: 0,
      unit: 'g PM2.5 / passenger-km',
      source: 'Zero tailpipe emissions.',
      verified: true,
    },
    speedKmh: {
      low: 11,
      mid: 14,
      high: 17,
      unit: 'km/h',
      source: 'Illustrative urban bicycle door-to-door speed.',
      verified: false,
    },
    defaultFareInrPerKm: {
      low: 0,
      mid: 0,
      high: 0,
      unit: '₹ / km',
      source: 'Zero direct trip fare (assumes owned bicycle).',
      verified: true,
    },
    baseFareInr: 0,
  },
  two_wheeler: {
    label: 'Two-Wheeler',
    shortCode: '2W',
    symbol: '🛵',
    isZeroCostDefault: false,
    exposureFactor: {
      low: 1.15,
      mid: 1.45,
      high: 1.85,
      unit: '× ambient PM2.5',
      source: 'Illustrative in-traffic exhaust-plume exposure factor for open two-wheelers.',
      verified: false,
    },
    co2GramsPerKm: {
      low: 42,
      mid: 58,
      high: 78,
      unit: 'g CO₂ / passenger-km',
      source: 'Illustrative Indian urban petrol scooter/motorcycle tailpipe CO₂ range.',
      verified: false,
    },
    pm25GramsPerKm: {
      low: 0.015,
      mid: 0.03,
      high: 0.055,
      unit: 'g PM2.5 / passenger-km',
      source: 'Illustrative petrol two-wheeler exhaust + non-exhaust PM2.5 range.',
      verified: false,
    },
    speedKmh: {
      low: 18,
      mid: 24,
      high: 30,
      unit: 'km/h',
      source: 'Illustrative congested urban two-wheeler average speed.',
      verified: false,
    },
    defaultFareInrPerKm: {
      low: 2.2,
      mid: 3.0,
      high: 4.0,
      unit: '₹ / km',
      source: 'Illustrative petrol fuel cost per km (user-editable).',
      verified: false,
    },
    baseFareInr: 0,
  },
  car: {
    label: 'Solo Car',
    shortCode: 'CAR',
    symbol: '🚗',
    isZeroCostDefault: false,
    exposureFactor: {
      low: 0.45,
      mid: 0.72,
      high: 1.05,
      unit: '× ambient PM2.5',
      source: 'Illustrative in-cabin PM2.5 factor (varies widely by AC recirculation & cabin filter state).',
      verified: false,
    },
    co2GramsPerKm: {
      low: 130,
      mid: 175,
      high: 230,
      unit: 'g CO₂ / passenger-km',
      source: 'Illustrative single-occupancy petrol/diesel urban passenger car CO₂ range.',
      verified: false,
    },
    pm25GramsPerKm: {
      low: 0.018,
      mid: 0.032,
      high: 0.055,
      unit: 'g PM2.5 / passenger-km',
      source: 'Illustrative urban car exhaust + tyre/brake wear PM2.5 range.',
      verified: false,
    },
    speedKmh: {
      low: 15,
      mid: 21,
      high: 28,
      unit: 'km/h',
      source: 'Illustrative urban car speed including parking overhead.',
      verified: false,
    },
    defaultFareInrPerKm: {
      low: 7,
      mid: 10,
      high: 14,
      unit: '₹ / km',
      source: 'Illustrative urban fuel + parking operating cost per km (user-editable).',
      verified: false,
    },
    baseFareInr: 15,
  },
  carpool: {
    label: 'Carpool (3 riders)',
    shortCode: 'CPL',
    symbol: '🚘',
    isZeroCostDefault: false,
    exposureFactor: {
      low: 0.48,
      mid: 0.75,
      high: 1.08,
      unit: '× ambient PM2.5',
      source: 'Illustrative shared-cabin PM2.5 factor with windows shut and recirculation.',
      verified: false,
    },
    co2GramsPerKm: {
      low: 44,
      mid: 60,
      high: 80,
      unit: 'g CO₂ / passenger-km',
      source: 'Illustrative passenger car CO₂ split across ~3 riders.',
      verified: false,
    },
    pm25GramsPerKm: {
      low: 0.006,
      mid: 0.011,
      high: 0.019,
      unit: 'g PM2.5 / passenger-km',
      source: 'Illustrative shared car exhaust + brake/tyre PM2.5 per passenger.',
      verified: false,
    },
    speedKmh: {
      low: 14,
      mid: 19,
      high: 25,
      unit: 'km/h',
      source: 'Illustrative carpool speed including brief pickup stop.',
      verified: false,
    },
    defaultFareInrPerKm: {
      low: 2.5,
      mid: 3.5,
      high: 5.0,
      unit: '₹ / km',
      source: 'Illustrative shared fuel split per passenger (user-editable).',
      verified: false,
    },
    baseFareInr: 5,
  },
  bus: {
    label: 'City Bus',
    shortCode: 'BUS',
    symbol: '🚌',
    isZeroCostDefault: false,
    exposureFactor: {
      low: 0.75,
      mid: 1.05,
      high: 1.4,
      unit: '× ambient PM2.5',
      source: 'Illustrative bus + roadside wait exposure factor (depends on open windows vs AC bus).',
      verified: false,
    },
    co2GramsPerKm: {
      low: 28,
      mid: 48,
      high: 75,
      unit: 'g CO₂ / passenger-km',
      source: 'Illustrative urban transit bus CO₂ per passenger-km.',
      verified: false,
    },
    pm25GramsPerKm: {
      low: 0.005,
      mid: 0.012,
      high: 0.025,
      unit: 'g PM2.5 / passenger-km',
      source: 'Illustrative urban bus PM2.5 per passenger-km across occupancy load.',
      verified: false,
    },
    speedKmh: {
      low: 11,
      mid: 15,
      high: 20,
      unit: 'km/h',
      source: 'Illustrative door-to-door urban bus speed including stops.',
      verified: false,
    },
    defaultFareInrPerKm: {
      low: 1.0,
      mid: 1.5,
      high: 2.2,
      unit: '₹ / km',
      source: 'Illustrative city bus fare per km (user-editable).',
      verified: false,
    },
    baseFareInr: 10,
  },
  metro: {
    label: 'Metro / Rail',
    shortCode: 'MTR',
    symbol: '🚇',
    isZeroCostDefault: false,
    exposureFactor: {
      low: 0.42,
      mid: 0.65,
      high: 0.95,
      unit: '× ambient PM2.5',
      source: 'Illustrative filtered AC metro coach + station access exposure multiplier.',
      verified: false,
    },
    co2GramsPerKm: {
      low: 16,
      mid: 28,
      high: 45,
      unit: 'g CO₂ / passenger-km',
      source: 'Illustrative grid-electricity urban metro CO₂ per passenger-km.',
      verified: false,
    },
    pm25GramsPerKm: {
      low: 0.002,
      mid: 0.005,
      high: 0.01,
      unit: 'g PM2.5 / passenger-km',
      source: 'Illustrative rail non-exhaust/upstream PM2.5 per passenger-km.',
      verified: false,
    },
    speedKmh: {
      low: 20,
      mid: 26,
      high: 34,
      unit: 'km/h',
      source: 'Illustrative metro door-to-door speed including station walk.',
      verified: false,
    },
    defaultFareInrPerKm: {
      low: 2.0,
      mid: 3.0,
      high: 4.5,
      unit: '₹ / km',
      source: 'Illustrative urban metro fare per km (user-editable).',
      verified: false,
    },
    baseFareInr: 10,
  },
};

export const ALL_TRANSPORT_MODES: TransportMode[] = [
  'walk',
  'cycle',
  'two_wheeler',
  'car',
  'bus',
  'metro',
  'carpool',
];

/**
 * Helper returning all unverified ("Illustrative") constants across assumptions.ts
 * for transparent display in UI and documentation.
 */
export function getUnverifiedTransportAssumptions(): Array<{
  mode: TransportMode;
  metric: string;
  unit: string;
  source: string;
}> {
  const list: Array<{ mode: TransportMode; metric: string; unit: string; source: string }> = [];
  for (const mode of ALL_TRANSPORT_MODES) {
    const set = TRANSPORT_MODE_ASSUMPTIONS[mode];
    const checks: Array<[string, UnitAssumptionConstant]> = [
      ['exposureFactor', set.exposureFactor],
      ['co2GramsPerKm', set.co2GramsPerKm],
      ['pm25GramsPerKm', set.pm25GramsPerKm],
      ['speedKmh', set.speedKmh],
      ['defaultFareInrPerKm', set.defaultFareInrPerKm],
    ];
    for (const [metric, constant] of checks) {
      if (!constant.verified) {
        list.push({ mode, metric, unit: constant.unit, source: constant.source });
      }
    }
  }
  return list;
}

