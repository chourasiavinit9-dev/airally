/**
 * Pure TypeScript domain types shared between the browser React app and the Express server.
 * Contains zero runtime imports (no Zod) so client code never bundles server validation schemas.
 */

export type Language = 'en' | 'hi' | 'bn';
export type AgeGroup = 'infant' | 'child' | 'adult' | 'senior';
export type HealthCondition = 'none' | 'asthma' | 'heart' | 'pregnancy' | 'copd';
export type HomeType = 'apartment' | 'house' | 'kutcha';
export type WindowSeal = 'sealed' | 'leaky';
export type CookingFuel = 'lpg' | 'induction' | 'biomass' | 'kerosene';
export type CommuteMode = 'walk' | 'bike' | 'bus' | 'car' | 'two_wheeler';
export type BudgetTier = '0' | '500' | '5000';
export type CostTier = 'free' | 'low' | 'medium';
export type AqiLevel =
  'good' | 'moderate' | 'sensitive' | 'unhealthy' | 'very_unhealthy' | 'hazardous';
export type AqiStandard = 'india' | 'us';
export type ThemeMode = 'light' | 'high-contrast' | 'dark';

export interface HouseholdMember {
  id: string;
  label: string;
  ageGroup: AgeGroup;
  conditions: HealthCondition[];
}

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

export interface RangeNumber {
  low: number;
  mid: number;
  high: number;
}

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

export interface DetectedRoomFeature {
  feature_id: string;
  what_saw: string;
  confidence: 'low' | 'medium' | 'high';
}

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

export interface GeocodeResult {
  name: string;
  admin1?: string;
  country?: string;
  lat: number;
  lng: number;
}

export interface GuidanceEntry {
  id: string;
  title: string;
  summary: string;
  topic: string;
  source: string;
  url: string;
  verified: boolean;
}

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

export interface OfflineCacheBundle {
  airQuality: AirQualitySnapshot | null;
  plan: DailyPlanResponse | null;
  hacks: HackEntry[];
  guidance: OfflineGuidance | null;
  savedAtIso: string;
  locationKey?: string;
}

export interface ReverseGeocodeResult {
  city: string;
  admin1?: string;
  pincode: string;
  lat: number;
  lng: number;
}

export interface AiStatusPayload {
  enabled: boolean;
  provider: 'anthropic' | 'gemini' | 'none';
  features: {
    planExplainer: boolean;
    roomVision: boolean;
    assistant: boolean;
  };
}

export interface AssistantWhyItem {
  kind: 'data' | 'rule' | 'guidance' | 'hack';
  ref: string;
}

export interface AssistantSourceItem {
  id: string;
  name: string;
  url: string;
  verified: boolean;
}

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
