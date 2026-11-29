import { z } from 'zod';

export const LanguageSchema = z.enum(['en', 'hi', 'bn']);
export type Language = z.infer<typeof LanguageSchema>;

export const AgeGroupSchema = z.enum(['infant', 'child', 'adult', 'senior']);
export const HealthConditionSchema = z.enum(['none', 'asthma', 'heart', 'pregnancy', 'copd']);

export const HouseholdMemberSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1).max(40),
  ageGroup: AgeGroupSchema,
  conditions: z.array(HealthConditionSchema).default(['none']),
});
export type HouseholdMember = z.infer<typeof HouseholdMemberSchema>;

export const HomeTypeSchema = z.enum(['apartment', 'house', 'kutcha']);
export const WindowSealSchema = z.enum(['sealed', 'leaky']);
export const CookingFuelSchema = z.enum(['lpg', 'induction', 'biomass', 'kerosene']);
export const CommuteModeSchema = z.enum(['walk', 'bike', 'bus', 'car', 'two_wheeler']);
export const BudgetTierSchema = z.enum(['0', '500', '5000']);
export type BudgetTier = z.infer<typeof BudgetTierSchema>;

export const HouseholdProfileSchema = z.object({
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
export type HouseholdProfile = z.infer<typeof HouseholdProfileSchema>;

export const AqiLevelSchema = z.enum([
  'good',
  'moderate',
  'sensitive',
  'unhealthy',
  'very_unhealthy',
  'hazardous',
]);
export type AqiLevel = z.infer<typeof AqiLevelSchema>;

export const StationReadingSchema = z.object({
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
export type StationReading = z.infer<typeof StationReadingSchema>;

export const ForecastHourSchema = z.object({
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
export type ForecastHour = z.infer<typeof ForecastHourSchema>;

export const AirQualitySnapshotSchema = z.object({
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
export type AirQualitySnapshot = z.infer<typeof AirQualitySnapshotSchema>;

export const RangeNumberSchema = z.object({
  low: z.number(),
  mid: z.number(),
  high: z.number(),
});
export type RangeNumber = z.infer<typeof RangeNumberSchema>;

export const ExposureReceiptSchema = z.object({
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
export type ExposureReceipt = z.infer<typeof ExposureReceiptSchema>;

export const CostTierSchema = z.enum(['free', 'low', 'medium']);
export type CostTier = z.infer<typeof CostTierSchema>;

export const PlanActionSchema = z.object({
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
export type PlanAction = z.infer<typeof PlanActionSchema>;

export const DailyPlanResponseSchema = z.object({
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
export type DailyPlanResponse = z.infer<typeof DailyPlanResponseSchema>;

export const HackEntrySchema = z.object({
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
export type HackEntry = z.infer<typeof HackEntrySchema>;

export const RoomFeatureDefinitionSchema = z.object({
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
export type RoomFeatureDefinition = z.infer<typeof RoomFeatureDefinitionSchema>;

export const DetectedRoomFeatureSchema = z.object({
  feature_id: z.string(),
  what_saw: z.string().min(2).max(260),
  confidence: z.enum(['low', 'medium', 'high']),
});
export type DetectedRoomFeature = z.infer<typeof DetectedRoomFeatureSchema>;

export const RoomAuditResponseSchema = z.object({
  risk_score: z.number().min(1).max(10),
  risk_label: z.enum(['Low', 'Moderate', 'High', 'Severe']),
  analysis_mode: z.enum(['demo_hotspots', 'ranked_list']).default('ranked_list'),
  sample_id: z.string().nullable().default(null),
  features: z.array(
    DetectedRoomFeatureSchema.extend({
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
export type RoomAuditResponse = z.infer<typeof RoomAuditResponseSchema>;

export const CommunityPledgeSchema = z.object({
  id: z.string(),
  actionKey: z.string(),
  title: z.string(),
  description: z.string(),
  cost_tier: CostTierSchema,
  participants: z.number().int().nonnegative(),
  goalParticipants: z.number().int().positive(),
  recentNote: z.string(),
});
export type CommunityPledge = z.infer<typeof CommunityPledgeSchema>;

export const GeocodeResultSchema = z.object({
  name: z.string(),
  admin1: z.string().optional(),
  country: z.string().optional(),
  lat: z.number(),
  lng: z.number(),
});
export type GeocodeResult = z.infer<typeof GeocodeResultSchema>;

export const GuidanceEntrySchema = z.object({
  id: z.string(),
  title: z.string(),
  summary: z.string(),
  topic: z.string(),
  source: z.string(),
  url: z.string(),
  verified: z.boolean(),
});
export type GuidanceEntry = z.infer<typeof GuidanceEntrySchema>;

export const OfflineGuidanceSchema = z.object({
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
export type OfflineGuidance = z.infer<typeof OfflineGuidanceSchema>;

export const DemoSmogSeedSchema = z.object({
  city: z.string(),
  pincode: z.string(),
  lat: z.number(),
  lng: z.number(),
  scenarioNote: z.string(),
  demoFamily: HouseholdProfileSchema,
  stations: z.array(StationReadingSchema),
  hourly: z.array(ForecastHourSchema.omit({ time: true })),
});
export type DemoSmogSeed = z.infer<typeof DemoSmogSeedSchema>;

export const CommunityDemoDataSchema = z.object({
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
export type CommunityDemoData = z.infer<typeof CommunityDemoDataSchema>;

export const AqiStandardSchema = z.enum(['india', 'us']);
export type AqiStandard = z.infer<typeof AqiStandardSchema>;

export const ThemeModeSchema = z.enum(['light', 'high-contrast', 'dark']);
export type ThemeMode = z.infer<typeof ThemeModeSchema>;

export const OfflineCacheBundleSchema = z.object({
  airQuality: AirQualitySnapshotSchema.nullable(),
  plan: DailyPlanResponseSchema.nullable(),
  hacks: z.array(HackEntrySchema),
  guidance: OfflineGuidanceSchema.nullable(),
  savedAtIso: z.string(),
  locationKey: z.string().optional(),
});
export type OfflineCacheBundle = z.infer<typeof OfflineCacheBundleSchema>;

export const ReverseGeocodeSchema = z.object({
  city: z.string(),
  admin1: z.string().optional(),
  pincode: z.string(),
  lat: z.number(),
  lng: z.number(),
});
export type ReverseGeocodeResult = z.infer<typeof ReverseGeocodeSchema>;

export const AiStatusPayloadSchema = z.object({
  enabled: z.boolean(),
  provider: z.enum(['anthropic', 'gemini', 'none']),
  features: z.object({
    planExplainer: z.boolean(),
    roomVision: z.boolean(),
    assistant: z.boolean(),
  }),
});
export type AiStatusPayload = z.infer<typeof AiStatusPayloadSchema>;

export const AssistantWhyItemSchema = z.object({
  kind: z.enum(['data', 'rule', 'guidance', 'hack']),
  ref: z.string(),
});
export type AssistantWhyItem = z.infer<typeof AssistantWhyItemSchema>;

export const AssistantSourceItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string(),
  verified: z.boolean(),
});
export type AssistantSourceItem = z.infer<typeof AssistantSourceItemSchema>;

export const AssistantResponsePayloadSchema = z.object({
  answer: z.string(),
  reply: z.string(),
  why: z.array(AssistantWhyItemSchema),
  sources: z.array(AssistantSourceItemSchema),
  mode: z.enum(['llm', 'retrieval']),
  isLive: z.boolean(),
  updatedAt: z.string(),
  disclaimer: z.string(),
});
export type AssistantResponsePayload = z.infer<typeof AssistantResponsePayloadSchema>;
