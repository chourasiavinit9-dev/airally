/**
 * Pure TypeScript domain types shared between the browser React app and the Express server.
 * Contains zero runtime imports (no Zod) so client code never bundles server validation schemas.
 */

/** Supported UI and assistant languages. */
export type Language = 'en' | 'hi' | 'bn';
/** Household member age category used to tune vulnerability weights. */
export type AgeGroup = 'infant' | 'child' | 'adult' | 'senior';
/** Health condition increasing respiratory/cardiac sensitivity to PM2.5. */
export type HealthCondition = 'none' | 'asthma' | 'heart' | 'pregnancy' | 'copd';
/** Dwelling structural category affecting outdoor-to-indoor particle infiltration. */
export type HomeType = 'apartment' | 'house' | 'kutcha';
/** Window perimeter sealing status controlling infiltration retention. */
export type WindowSeal = 'sealed' | 'leaky';
/** Primary household cooking fuel determining indoor PM2.5 emissions. */
export type CookingFuel = 'lpg' | 'induction' | 'biomass' | 'kerosene';
/** Primary household commute mode used for exposure-receipt multipliers. */
export type CommuteMode = 'walk' | 'bike' | 'bus' | 'car' | 'two_wheeler';
/** Monthly protection budget ceiling in INR (`'0'`, `'500'`, or `'5000'`). */
export type BudgetTier = '0' | '500' | '5000';
/** Action affordability classification (`free`, `low`, or `medium`). */
export type CostTier = 'free' | 'low' | 'medium';
/** Six-band air-quality severity level shared across India NAQI and US EPA badges. */
export type AqiLevel =
  'good' | 'moderate' | 'sensitive' | 'unhealthy' | 'very_unhealthy' | 'hazardous';
/** Display AQI reporting scale selector (`india` CPCB NAQI vs `us` EPA NowCast). */
export type AqiStandard = 'india' | 'us';
/** Accessible UI palette mode (`light`, `high-contrast` AAA, or `dark`). */
export type ThemeMode = 'light' | 'high-contrast' | 'dark';

/** Single family member entry stored in a household profile. */
export interface HouseholdMember {
  id: string;
  label: string;
  ageGroup: AgeGroup;
  conditions: HealthCondition[];
}

/** Privacy-local household context used for exposure calculations, plans, and routing. */
export interface HouseholdProfile {
  city: string;
  pincode: string;
  lat: number;
  lng: number;
  members: HouseholdMember[];
  homeType: HomeType;
  windows: WindowSeal;
  cookingFuel: CookingFuel;
  commuteMode: CommuteMode;
  schoolRunHour: number | null;
  outdoorWork: boolean;
  budgetTier: BudgetTier;
  language: Language;
  hasPurifier: boolean;
  usesIncenseOrCoil: boolean;
}

/** Ground monitoring station PM2.5/AQI reading normalised from OpenAQ or demo data. */
export interface StationReading {
  id: string | number;
  name: string;
  lat: number;
  lng: number;
  distanceKm: number;
  pm25: number;
  aqi: number;
  level: AqiLevel;
  timestamp: string;
}

/** Single hourly PM2.5 + weather forecast slice produced by Open-Meteo or demo fallback. */
export interface ForecastHour {
  time: string;
  hour: number;
  pm25: number;
  pm10?: number;
  aqi: number;
  no2?: number;
  ozone?: number;
  tempC: number;
  humidity: number;
  windKmh: number;
  windDirDeg: number;
  precipMm: number;
  boundaryLayerM: number | null;
  inversionRisk: 'low' | 'moderate' | 'high';
}

/** Complete current + 24h air-quality and meteorology payload returned by `/api/air-quality`. */
export interface AirQualitySnapshot {
  pm25: number;
  aqi: number;
  level: AqiLevel;
  source: 'measured' | 'modelled';
  sourceLabel: string;
  station: StationReading | null;
  nearbyStations: StationReading[];
  timestamp: string;
  freshnessMinutes: number;
  demoMode: boolean;
  demoReason: string | null;
  currentWeather: {
    tempC: number;
    humidity: number;
    windKmh: number;
    windDirDeg: number;
    precipMm: number;
    inversionRisk: 'low' | 'moderate' | 'high';
    inversionProxyUsed: 'boundary_layer_height' | 'temp_wind_proxy';
  };
  hourly: ForecastHour[];
  bestWindow: {
    startHour: number;
    endHour: number;
    avgPm25: number;
  };
  worstWindow: {
    startHour: number;
    endHour: number;
    avgPm25: number;
  };
}

/** Low/mid/high uncertainty triplet returned by the exposure dose estimator. */
export interface RangeNumber {
  low: number;
  mid: number;
  high: number;
}

/** Deterministic 24-hour exposure accounting summary linking actions to PM2.5 dose reduction. */
export interface ExposureReceipt {
  baselineDailyDoseUgm3h: number;
  baselineAvg24hPm25: number;
  plannedDailyDoseUgm3h: RangeNumber;
  plannedAvg24hPm25: RangeNumber;
  avoidedDoseUgm3h: RangeNumber;
  percentReduction: RangeNumber;
  whoGuideline24hUgm3: number;
  whoMultipleBaseline: number;
  whoMultiplePlanned: RangeNumber;
  hoursAnalyzed: number;
  appliedInterventionIds: string[];
  assumptionIds: string[];
  explanation?: string;
}

/** Single time-slotted household action item inside a generated daily protection plan. */
export interface PlanAction {
  id: string;
  hackId: string | null;
  time: string;
  title: string;
  why: string;
  cost_tier: CostTier;
  impact_range: string;
  confidence: 'low' | 'medium' | 'high';
  category: 'ventilation' | 'commute' | 'mask' | 'cooking' | 'outdoor' | 'vulnerable' | 'general';
  isGeneralGuidance: boolean;
}

/** Complete `/api/plan` payload combining status summary, actions, and grounded exposure receipt. */
export interface DailyPlanResponse {
  status: {
    level: AqiLevel;
    one_line: string;
    right_now: string;
  };
  actions: PlanAction[];
  why_it_matters: string;
  receipt: ExposureReceipt;
  receipt_summary: string;
  tomorrow_tip: string;
  disclaimers: string[];
  meta: {
    provider: 'anthropic' | 'gemini' | 'rule-based';
    toolsCalled: string[];
    demoMode: boolean;
    groundingVerified: boolean;
    generatedAt: string;
    language: Language;
  };
}

/** Curated clean-air intervention entry from `data/hacks.json`. */
export interface HackEntry {
  id: string;
  title: string;
  steps: string[];
  cost_tier: CostTier;
  room_fix_tab: 'free' | 'diy' | 'upgrade';
  pm25_reduction_range: string;
  evidence_note: string;
  applicable_to: {
    home_types: HomeType[];
    fuels: CookingFuel[];
    min_budget: BudgetTier;
  };
  tags: string[];
}

/** Catalog metadata and risk weights for an indoor room feature checked during room audits. */
export interface RoomFeatureDefinition {
  feature_id: string;
  label: string;
  risk_weight: number;
  direction: 'risk' | 'protective';
  short_note: string;
  fix_hack_ids: {
    free: string[];
    diy: string[];
    upgrade: string[];
  };
}

/** Raw detected indoor air feature reported by vision analysis or demo room inspection. */
export interface DetectedRoomFeature {
  feature_id: string;
  what_saw: string;
  confidence: 'low' | 'medium' | 'high';
}

/** Complete `/api/room-audit` response containing risk score, detected features, and tiered fixes. */
export interface RoomAuditResponse {
  risk_score: number;
  risk_label: 'Low' | 'Moderate' | 'High' | 'Severe';
  analysis_mode: 'demo_hotspots' | 'ranked_list';
  sample_id: string | null;
  features: Array<
    DetectedRoomFeature & {
      label: string;
      direction: 'risk' | 'protective';
      risk_weight: number;
    }
  >;
  fixes: {
    free: HackEntry[];
    diy: HackEntry[];
    upgrade: HackEntry[];
  };
  privacy_note: string;
  provider: 'anthropic' | 'gemini' | 'demo-vision';
  demoMode: boolean;
}

/** Neighbourhood pledge row displayed in the Community Ledger view. */
export interface CommunityPledge {
  id: string;
  actionKey: string;
  title: string;
  description: string;
  cost_tier: CostTier;
  participants: number;
  goalParticipants: number;
  recentNote: string;
}

/** Forward geocoding match returned by `/api/geocode`. */
export interface GeocodeResult {
  name: string;
  admin1?: string;
  country?: string;
  lat: number;
  lng: number;
}

/** Verified public health guidance citation surfaced in the Ask assistant and Offline Guidance. */
export interface GuidanceEntry {
  id: string;
  title: string;
  summary: string;
  topic: string;
  source: string;
  url: string;
  verified: boolean;
}

/** Offline fallback health guidance bundle stored in `data/guidance.json`. */
export interface OfflineGuidance {
  version: string;
  disclaimer: string;
  quickFiveMinuteActions: Array<{
    id: string;
    title: string;
    effortMinutes: number;
    estimatedImpactScore: number;
    cost_tier: 'free';
    why: string;
  }>;
  emergencySigns: string[];
  offlineNotice: string;
  entries?: GuidanceEntry[];
}

/** Deterministic 24-hour demo air-quality seed used when live upstreams fail or demo mode is forced. */
export interface DemoSmogSeed {
  city: string;
  pincode: string;
  lat: number;
  lng: number;
  scenarioNote: string;
  demoFamily: HouseholdProfile;
  stations: StationReading[];
  hourly: Array<Omit<ForecastHour, 'time'>>;
}

/** Demo neighbourhood pledge, leaderboard, and weekly challenge dataset from `/api/community`. */
export interface CommunityDemoData {
  simulatedNotice: string;
  groupName: string;
  collectiveGoalPledges: number;
  pledges: CommunityPledge[];
  leaderboard: Array<{
    id: string;
    name: string;
    type: string;
    households: number;
    avgScore: number;
    weeklyActions: number;
  }>;
  challenges: Array<{
    id: string;
    title: string;
    subtitle: string;
    progress: number;
    target: number;
    rewardNote: string;
    actionKey: string;
  }>;
}

/** LocalStorage snapshot bundling latest air quality, plan, hacks, and guidance for offline mode. */
export interface OfflineCacheBundle {
  airQuality: AirQualitySnapshot | null;
  plan: DailyPlanResponse | null;
  hacks: HackEntry[];
  guidance: OfflineGuidance | null;
  savedAtIso: string;
  locationKey?: string;
}

/** City and pincode lookup returned by `/api/reverse-geocode`. */
export interface ReverseGeocodeResult {
  city: string;
  admin1?: string;
  pincode: string;
  lat: number;
  lng: number;
}

/** Runtime AI provider availability payload returned by `/api/ai-status`. */
export interface AiStatusPayload {
  enabled: boolean;
  provider: 'anthropic' | 'gemini' | 'none';
  features: {
    planExplainer: boolean;
    roomVision: boolean;
    assistant: boolean;
  };
}

/** Structured grounding reference explaining why an assistant statement was made. */
export interface AssistantWhyItem {
  kind: 'data' | 'rule' | 'guidance' | 'hack';
  ref: string;
}

/** Cited source metadata displayed under grounded Ask AirAlly answers. */
export interface AssistantSourceItem {
  id: string;
  name: string;
  url: string;
  verified: boolean;
}

/** Grounded chat response returned by `/api/assistant`. */
export interface AssistantResponsePayload {
  answer: string;
  reply: string;
  why: AssistantWhyItem[];
  sources: AssistantSourceItem[];
  mode: 'llm' | 'retrieval';
  isLive: boolean;
  updatedAt: string;
  disclaimer: string;
}
