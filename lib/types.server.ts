/**
 * Server-only Zod validation schemas bound to the TypeScript contracts in `types.client.ts`.
 * Kept separate so Vite/Rollup never bundles full backend validation schemas into client JS.
 */
import { z } from 'zod';
import type {
  AiStatusPayload,
  AirQualitySnapshot,
  AqiLevel,
  AqiStandard,
  AssistantResponsePayload,
  AssistantSourceItem,
  AssistantWhyItem,
  BudgetTier,
  CommunityDemoData,
  CommunityPledge,
  CostTier,
  DailyPlanResponse,
  DemoSmogSeed,
  DetectedRoomFeature,
  ExposureReceipt,
  ForecastHour,
  GeocodeResult,
  GuidanceEntry,
  HackEntry,
  HouseholdMember,
  HouseholdProfile,
  Language,
  OfflineCacheBundle,
  OfflineGuidance,
  PlanAction,
  RangeNumber,
  ReverseGeocodeResult,
  RoomAuditResponse,
  RoomFeatureDefinition,
  StationReading,
  ThemeMode,
} from './types.client.ts';

/** Supported UI and assistant language codes (`en`, `hi`, `bn`). */
export const LanguageSchema: z.ZodType<Language> = z.enum(['en', 'hi', 'bn']);
/** Household member age-bracket enum schema. */
export const AgeGroupSchema = z.enum(['infant', 'child', 'adult', 'senior']);
/** Vulnerability health condition enum schema. */
export const HealthConditionSchema = z.enum(['none', 'asthma', 'heart', 'pregnancy', 'copd']);

/** Zod schema validating an individual household member profile entry. */
export const HouseholdMemberSchema: z.ZodType<HouseholdMember> = z.object({
  id: z.string().min(1),
  label: z.string().min(1).max(40),
  ageGroup: AgeGroupSchema,
  conditions: z.array(HealthConditionSchema).default(['none']),
});

/** Housing structure classification schema (`apartment`, `house`, `kutcha`). */
export const HomeTypeSchema = z.enum(['apartment', 'house', 'kutcha']);
/** Window airtightness classification schema (`sealed`, `leaky`). */
export const WindowSealSchema = z.enum(['sealed', 'leaky']);
/** Primary cooking fuel classification schema. */
export const CookingFuelSchema = z.enum(['lpg', 'induction', 'biomass', 'kerosene']);
/** Primary commute mode classification schema. */
export const CommuteModeSchema = z.enum(['walk', 'bike', 'bus', 'car', 'two_wheeler']);
/** Monthly air-protection budget tier schema (`'0'`, `'500'`, `'5000'`). */
export const BudgetTierSchema: z.ZodType<BudgetTier> = z.enum(['0', '500', '5000']);

/** Server validation schema for incoming `HouseholdProfile` API payloads. */
export const HouseholdProfileSchema: z.ZodType<HouseholdProfile> = z.object({
  city: z.string().min(1).max(100),
  pincode: z.string().max(12).default('713301'),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  members: z.array(HouseholdMemberSchema).min(1).max(12),
  homeType: HomeTypeSchema,
  windows: WindowSealSchema,
  cookingFuel: CookingFuelSchema,
  commuteMode: CommuteModeSchema,
  schoolRunHour: z.number().int().min(5).max(11).nullable(),
  outdoorWork: z.boolean(),
  budgetTier: BudgetTierSchema,
  language: LanguageSchema.default('en'),
  hasPurifier: z.boolean().optional().default(false),
  usesIncenseOrCoil: z.boolean().optional().default(false),
});

/** 6-band CPCB/EPA-mapped severity level schema. */
export const AqiLevelSchema: z.ZodType<AqiLevel> = z.enum([
  'good',
  'moderate',
  'sensitive',
  'unhealthy',
  'very_unhealthy',
  'hazardous',
]);

/** Validated monitoring station reading entry from OpenAQ or demo fallback. */
export const StationReadingSchema: z.ZodType<StationReading> = z.object({
  id: z.union([z.string(), z.number()]),
  name: z.string(),
  lat: z.number(),
  lng: z.number(),
  distanceKm: z.number().nonnegative(),
  pm25: z.number().nonnegative(),
  aqi: z.number().nonnegative(),
  level: AqiLevelSchema,
  timestamp: z.string(),
});

/** Single hourly forecast data point schema combining PM2.5 and meteorology. */
export const ForecastHourSchema: z.ZodType<ForecastHour> = z.object({
  time: z.string(),
  hour: z.number().int().min(0).max(23),
  pm25: z.number().nonnegative(),
  pm10: z.number().nonnegative().optional(),
  aqi: z.number().nonnegative(),
  no2: z.number().nonnegative().optional(),
  ozone: z.number().nonnegative().optional(),
  tempC: z.number(),
  humidity: z.number().min(0).max(100),
  windKmh: z.number().nonnegative(),
  windDirDeg: z.number().min(0).max(360),
  precipMm: z.number().nonnegative(),
  boundaryLayerM: z.number().nonnegative().nullable(),
  inversionRisk: z.enum(['low', 'moderate', 'high']),
});

/** Complete `/api/air-quality` response schema. */
export const AirQualitySnapshotSchema: z.ZodType<AirQualitySnapshot> = z.object({
  pm25: z.number().nonnegative(),
  aqi: z.number().nonnegative(),
  level: AqiLevelSchema,
  source: z.enum(['measured', 'modelled']),
  sourceLabel: z.string(),
  station: StationReadingSchema.nullable(),
  nearbyStations: z.array(StationReadingSchema),
  timestamp: z.string(),
  freshnessMinutes: z.number().nonnegative(),
  demoMode: z.boolean(),
  demoReason: z.string().nullable(),
  currentWeather: z.object({
    tempC: z.number(),
    humidity: z.number(),
    windKmh: z.number(),
    windDirDeg: z.number(),
    precipMm: z.number(),
    inversionRisk: z.enum(['low', 'moderate', 'high']),
    inversionProxyUsed: z.enum(['boundary_layer_height', 'temp_wind_proxy']),
  }),
  hourly: z.array(ForecastHourSchema),
  bestWindow: z.object({
    startHour: z.number().int().min(0).max(23),
    endHour: z.number().int().min(0).max(23),
    avgPm25: z.number().nonnegative(),
  }),
  worstWindow: z.object({
    startHour: z.number().int().min(0).max(23),
    endHour: z.number().int().min(0).max(23),
    avgPm25: z.number().nonnegative(),
  }),
});

/** Low/mid/high uncertainty range triplet schema. */
export const RangeNumberSchema: z.ZodType<RangeNumber> = z.object({
  low: z.number(),
  mid: z.number(),
  high: z.number(),
});

/** Deterministic 24-hour exposure dose receipt schema. */
export const ExposureReceiptSchema: z.ZodType<ExposureReceipt> = z.object({
  baselineDailyDoseUgm3h: z.number().nonnegative(),
  baselineAvg24hPm25: z.number().nonnegative(),
  plannedDailyDoseUgm3h: RangeNumberSchema,
  plannedAvg24hPm25: RangeNumberSchema,
  avoidedDoseUgm3h: RangeNumberSchema,
  percentReduction: RangeNumberSchema,
  whoGuideline24hUgm3: z.number(),
  whoMultipleBaseline: z.number().nonnegative(),
  whoMultiplePlanned: RangeNumberSchema,
  hoursAnalyzed: z.number().int().min(0).max(24),
  appliedInterventionIds: z.array(z.string()),
  assumptionIds: z.array(z.string()),
  explanation: z.string().optional(),
});

/** Action cost tier schema (`free`, `low`, `medium`). */
export const CostTierSchema: z.ZodType<CostTier> = z.enum(['free', 'low', 'medium']);

/** Scheduled household protection action schema. */
export const PlanActionSchema: z.ZodType<PlanAction> = z.object({
  id: z.string(),
  hackId: z.string().nullable(),
  time: z.string(),
  title: z.string(),
  why: z.string(),
  cost_tier: CostTierSchema,
  impact_range: z.string(),
  confidence: z.enum(['low', 'medium', 'high']),
  category: z.enum([
    'ventilation',
    'commute',
    'mask',
    'cooking',
    'outdoor',
    'vulnerable',
    'general',
  ]),
  isGeneralGuidance: z.boolean().optional().default(false),
});

/** Complete `/api/plan` payload schema validated before caching or returning to clients. */
export const DailyPlanResponseSchema: z.ZodType<DailyPlanResponse> = z.object({
  status: z.object({
    level: AqiLevelSchema,
    one_line: z.string(),
    right_now: z.string(),
  }),
  actions: z.array(PlanActionSchema).min(1).max(5),
  why_it_matters: z.string(),
  receipt: ExposureReceiptSchema,
  receipt_summary: z.string(),
  tomorrow_tip: z.string(),
  disclaimers: z.array(z.string()).min(1),
  meta: z.object({
    provider: z.enum(['anthropic', 'gemini', 'rule-based']),
    toolsCalled: z.array(z.string()),
    demoMode: z.boolean(),
    groundingVerified: z.boolean(),
    generatedAt: z.string(),
    language: LanguageSchema,
  }),
});

/** Clean-air intervention schema for `data/hacks.json`. */
export const HackEntrySchema: z.ZodType<HackEntry> = z.object({
  id: z.string(),
  title: z.string(),
  steps: z.array(z.string()).min(1),
  cost_tier: CostTierSchema,
  room_fix_tab: z.enum(['free', 'diy', 'upgrade']),
  pm25_reduction_range: z.string(),
  evidence_note: z.string(),
  applicable_to: z.object({
    home_types: z.array(HomeTypeSchema),
    fuels: z.array(CookingFuelSchema),
    min_budget: BudgetTierSchema,
  }),
  tags: z.array(z.string()),
});

/** Indoor room-feature catalog definition schema (`data/room_features.json`). */
export const RoomFeatureDefinitionSchema: z.ZodType<RoomFeatureDefinition> = z.object({
  feature_id: z.string(),
  label: z.string(),
  risk_weight: z.number().min(-2).max(4),
  direction: z.enum(['risk', 'protective']),
  short_note: z.string(),
  fix_hack_ids: z.object({
    free: z.array(z.string()),
    diy: z.array(z.string()),
    upgrade: z.array(z.string()),
  }),
});

/** Single detected room feature schema returned by room-auditor inference. */
export const DetectedRoomFeatureSchema: z.ZodType<DetectedRoomFeature> = z.object({
  feature_id: z.string(),
  what_saw: z.string().min(2).max(260),
  confidence: z.enum(['low', 'medium', 'high']),
});

/** Complete `/api/room-audit` response schema. */
export const RoomAuditResponseSchema: z.ZodType<RoomAuditResponse> = z.object({
  risk_score: z.number().min(1).max(10),
  risk_label: z.enum(['Low', 'Moderate', 'High', 'Severe']),
  analysis_mode: z.enum(['demo_hotspots', 'ranked_list']).default('ranked_list'),
  sample_id: z.string().nullable().default(null),
  features: z.array(
    z.object({
      feature_id: z.string(),
      what_saw: z.string().min(2).max(260),
      confidence: z.enum(['low', 'medium', 'high']),
      label: z.string(),
      direction: z.enum(['risk', 'protective']),
      risk_weight: z.number(),
    }),
  ),
  fixes: z.object({
    free: z.array(HackEntrySchema),
    diy: z.array(HackEntrySchema),
    upgrade: z.array(HackEntrySchema),
  }),
  privacy_note: z.string(),
  provider: z.enum(['anthropic', 'gemini', 'demo-vision']),
  demoMode: z.boolean(),
});

/** Community pledge item schema. */
export const CommunityPledgeSchema: z.ZodType<CommunityPledge> = z.object({
  id: z.string(),
  actionKey: z.string(),
  title: z.string(),
  description: z.string(),
  cost_tier: CostTierSchema,
  participants: z.number().int().nonnegative(),
  goalParticipants: z.number().int().positive(),
  recentNote: z.string(),
});

/** Forward geocode result schema for `/api/geocode`. */
export const GeocodeResultSchema: z.ZodType<GeocodeResult> = z.object({
  name: z.string(),
  admin1: z.string().optional(),
  country: z.string().optional(),
  lat: z.number(),
  lng: z.number(),
});

/** Verified public-health guidance citation entry schema. */
export const GuidanceEntrySchema: z.ZodType<GuidanceEntry> = z.object({
  id: z.string(),
  title: z.string(),
  summary: z.string(),
  topic: z.string(),
  source: z.string(),
  url: z.string(),
  verified: z.boolean(),
});

/** Offline fallback guidance bundle schema (`data/guidance.json`). */
export const OfflineGuidanceSchema: z.ZodType<OfflineGuidance> = z.object({
  version: z.string(),
  disclaimer: z.string(),
  quickFiveMinuteActions: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      effortMinutes: z.number(),
      estimatedImpactScore: z.number(),
      cost_tier: z.literal('free'),
      why: z.string(),
    }),
  ),
  emergencySigns: z.array(z.string()),
  offlineNotice: z.string(),
  entries: z.array(GuidanceEntrySchema).optional(),
});

const ForecastHourOmitTimeSchema: z.ZodType<Omit<ForecastHour, 'time'>> = z.object({
  hour: z.number().int().min(0).max(23),
  pm25: z.number().nonnegative(),
  pm10: z.number().nonnegative().optional(),
  aqi: z.number().nonnegative(),
  no2: z.number().nonnegative().optional(),
  ozone: z.number().nonnegative().optional(),
  tempC: z.number(),
  humidity: z.number().min(0).max(100),
  windKmh: z.number().nonnegative(),
  windDirDeg: z.number().min(0).max(360),
  precipMm: z.number().nonnegative(),
  boundaryLayerM: z.number().nonnegative().nullable(),
  inversionRisk: z.enum(['low', 'moderate', 'high']),
});

/** Offline demo air-quality seed schema (`data/demo/asansol-smog.json`). */
export const DemoSmogSeedSchema: z.ZodType<DemoSmogSeed> = z.object({
  city: z.string(),
  pincode: z.string(),
  lat: z.number(),
  lng: z.number(),
  scenarioNote: z.string(),
  demoFamily: HouseholdProfileSchema,
  stations: z.array(StationReadingSchema),
  hourly: z.array(ForecastHourOmitTimeSchema),
});

/** Demo community pledges, leaderboard, and weekly challenges schema (`data/demo/community.json`). */
export const CommunityDemoDataSchema: z.ZodType<CommunityDemoData> = z.object({
  simulatedNotice: z.string(),
  groupName: z.string(),
  collectiveGoalPledges: z.number().int().nonnegative(),
  pledges: z.array(CommunityPledgeSchema),
  leaderboard: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      type: z.string(),
      households: z.number().int().nonnegative(),
      avgScore: z.number(),
      weeklyActions: z.number().int().nonnegative(),
    }),
  ),
  challenges: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      subtitle: z.string(),
      progress: z.number().nonnegative(),
      target: z.number().positive(),
      rewardNote: z.string(),
      actionKey: z.string(),
    }),
  ),
});

/** Display AQI standard enum schema (`india` CPCB vs `us` EPA). */
export const AqiStandardSchema: z.ZodType<AqiStandard> = z.enum(['india', 'us']);
/** UI colour theme mode enum schema (`light`, `high-contrast`, `dark`). */
export const ThemeModeSchema: z.ZodType<ThemeMode> = z.enum(['light', 'high-contrast', 'dark']);

/** LocalStorage offline cache bundle schema used to validate persisted snapshots. */
export const OfflineCacheBundleSchema = z.object({
  airQuality: AirQualitySnapshotSchema.nullable(),
  plan: DailyPlanResponseSchema.nullable(),
  hacks: z.array(HackEntrySchema),
  guidance: OfflineGuidanceSchema.nullable(),
  savedAtIso: z.string(),
  locationKey: z.string().optional(),
}) satisfies z.ZodType<OfflineCacheBundle>;

/** Reverse geocode response schema for `/api/reverse-geocode`. */
export const ReverseGeocodeSchema = z.object({
  city: z.string(),
  admin1: z.string().optional(),
  pincode: z.string(),
  lat: z.number(),
  lng: z.number(),
}) satisfies z.ZodType<ReverseGeocodeResult>;

/** Runtime AI capability payload schema returned by `/api/ai-status`. */
export const AiStatusPayloadSchema = z.object({
  enabled: z.boolean(),
  provider: z.enum(['anthropic', 'gemini', 'none']),
  features: z.object({
    planExplainer: z.boolean(),
    roomVision: z.boolean(),
    assistant: z.boolean(),
  }),
}) satisfies z.ZodType<AiStatusPayload>;

/** Grounding explanation item schema attached to assistant answers. */
export const AssistantWhyItemSchema: z.ZodType<AssistantWhyItem> = z.object({
  kind: z.enum(['data', 'rule', 'guidance', 'hack']),
  ref: z.string(),
});

/** Grounded source citation schema attached to assistant answers. */
export const AssistantSourceItemSchema: z.ZodType<AssistantSourceItem> = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string(),
  verified: z.boolean(),
});

/** Complete `/api/assistant` payload schema. */
export const AssistantResponsePayloadSchema = z.object({
  answer: z.string(),
  reply: z.string(),
  why: z.array(AssistantWhyItemSchema),
  sources: z.array(AssistantSourceItemSchema),
  mode: z.enum(['llm', 'retrieval']),
  isLive: z.boolean(),
  updatedAt: z.string(),
  disclaimer: z.string(),
}) satisfies z.ZodType<AssistantResponsePayload>;
