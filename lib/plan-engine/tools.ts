/**
 * LLM tool declarations, JSON schema instructions, and deterministic tool executor
 * backing GenAI daily-plan tool calls (`get_air_quality`, `get_forecast`, `calc_exposure`, `get_hacks`).
 */
import { getAirQualityAndForecast, getFilteredHacks } from '../data-tools.ts';
import { calculateExposureReceipt } from '../exposure.ts';
import type { ToolSpec } from '../llm/provider.ts';
import type { AirQualitySnapshot, ExposureReceipt, HackEntry, HouseholdProfile } from '../types.ts';

/** Mutable accumulator populated lazily as LLM or fallback plan tools run. */
export interface ToolExecutionState {
  aq: AirQualitySnapshot | null;
  receipt: ExposureReceipt | null;
  hacks: HackEntry[] | null;
  toolsCalled: Set<string>;
}

/** Strict JSON response contract embedded in the LLM planner prompt. */
export const PLAN_JSON_INSTRUCTION = `Return ONLY valid JSON matching this exact shape:
{
  "status": { "level": "good|moderate|sensitive|unhealthy|very_unhealthy|hazardous", "one_line": "...", "right_now": "..." },
  "actions": [
    {
      "id": "act-1",
      "hackId": "exact_id_from_get_hacks_or_null",
      "time": "specific time window",
      "title": "short action",
      "why": "one plain sentence using tool numbers only",
      "cost_tier": "free|low|medium",
      "impact_range": "range from get_hacks or calc_exposure",
      "confidence": "low|medium|high",
      "category": "ventilation|commute|mask|cooking|outdoor|vulnerable|general",
      "isGeneralGuidance": false
    }
  ],
  "why_it_matters": "1-2 plain sentences referencing tool numbers",
  "receipt_summary": "EXACTLY 3 short sentences at a 12-year-old reading level using ONLY numbers from calc_exposure, including one honest caveat.",
  "tomorrow_tip": "one practical action for tomorrow",
  "disclaimers": ["Not medical advice...", "Seek care for breathlessness, chest pain, or severe wheeze."]
}`;

/** Tool schemas declared to the unified LLM provider for grounded plan generation. */
export const PLAN_TOOLS: ToolSpec[] = [
  {
    name: 'get_air_quality',
    description: 'Fetch current PM2.5, US AQI, source (measured vs modelled), and nearest station.',
    parameters: {
      type: 'object',
      properties: {
        lat: { type: 'number' },
        lng: { type: 'number' },
      },
      required: ['lat', 'lng'],
    },
  },
  {
    name: 'get_forecast',
    description: 'Fetch 24-hour weather, PM2.5 forecast, best/worst windows, and inversion risk.',
    parameters: {
      type: 'object',
      properties: {
        lat: { type: 'number' },
        lng: { type: 'number' },
        hours: { type: 'number' },
      },
      required: ['lat', 'lng', 'hours'],
    },
  },
  {
    name: 'calc_exposure',
    description:
      'Run deterministic baseline vs planned exposure math from impactEngine.ts and return low/mid/high ranges.',
    parameters: {
      type: 'object',
      properties: {
        includeBreakdown: { type: 'boolean' },
      },
    },
  },
  {
    name: 'get_hacks',
    description: 'Return eligible Rs 0-first indoor air hacks and swaps from the curated library.',
    parameters: {
      type: 'object',
      properties: {
        includeAllFree: { type: 'boolean' },
      },
    },
  },
];

async function ensureAirQuality(
  profile: HouseholdProfile,
  forceDemo: boolean,
  state: ToolExecutionState,
): Promise<AirQualitySnapshot> {
  if (!state.aq) {
    state.aq = await getAirQualityAndForecast(profile.lat, profile.lng, { forceDemo });
  }
  return state.aq;
}

/** Creates the stateful tool dispatch callback passed to `generateLlmWithTools`. */
export function createToolExecutor(
  profile: HouseholdProfile,
  forceDemo: boolean,
  state: ToolExecutionState,
) {
  return async (name: string): Promise<unknown> => {
    state.toolsCalled.add(name);
    if (name === 'get_air_quality') {
      const aq = await ensureAirQuality(profile, forceDemo, state);
      return {
        pm25: aq.pm25,
        aqi: aq.aqi,
        level: aq.level,
        source: aq.source,
        sourceLabel: aq.sourceLabel,
        station: aq.station,
        timestamp: aq.timestamp,
        demoMode: aq.demoMode,
      };
    }
    if (name === 'get_forecast') {
      const aq = await ensureAirQuality(profile, forceDemo, state);
      return {
        currentWeather: aq.currentWeather,
        bestWindow: aq.bestWindow,
        worstWindow: aq.worstWindow,
        hourlySummary: aq.hourly.map((h) => ({
          hour: h.hour,
          pm25: h.pm25,
          aqi: h.aqi,
          tempC: h.tempC,
          windKmh: h.windKmh,
          inversionRisk: h.inversionRisk,
        })),
      };
    }
    if (name === 'calc_exposure') {
      const aq = await ensureAirQuality(profile, forceDemo, state);
      state.receipt = calculateExposureReceipt(profile, aq.hourly);
      return state.receipt;
    }
    if (name === 'get_hacks') {
      state.hacks = getFilteredHacks(profile);
      return state.hacks.slice(0, 14).map((h) => ({
        id: h.id,
        title: h.title,
        cost_tier: h.cost_tier,
        pm25_reduction_range: h.pm25_reduction_range,
        evidence_note: h.evidence_note,
      }));
    }
    return { error: `Unknown tool ${name}` };
  };
}
