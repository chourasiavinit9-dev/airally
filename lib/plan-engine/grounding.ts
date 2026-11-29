/**
 * LLM plan schema parsing, numeric grounding enforcement, and hack-id sanitization
 * before AI-authored daily plan responses reach callers.
 */
import { z } from 'zod';
import { COST_ORDER } from '../constants.ts';
import {
  collectExposureGroundingNumbers,
  collectWeatherGroundingNumbers,
  verifyNumericGrounding,
} from '../prompts/system.ts';
import {
  DailyPlanResponseSchema,
  PlanActionSchema,
  type AirQualitySnapshot,
  type DailyPlanResponse,
  type ExposureReceipt,
  type HackEntry,
  type Language,
} from '../types.ts';
import { getDisclaimers } from './formatting.ts';

/** Strict Zod schema enforced on LLM JSON plan completions. */
export const LlmPlanPayloadSchema = z.object({
  status: z.object({
    level: z.enum(['good', 'moderate', 'sensitive', 'unhealthy', 'very_unhealthy', 'hazardous']),
    one_line: z.string().min(4),
    right_now: z.string().min(4),
  }),
  actions: z.array(PlanActionSchema).min(1).max(5),
  why_it_matters: z.string().min(4),
  receipt_summary: z.string().min(10),
  tomorrow_tip: z.string().min(4),
  disclaimers: z.array(z.string()).min(1),
});

/** Parsed shape of a raw LLM daily-plan JSON completion. */
export type LlmPlanPayload = z.infer<typeof LlmPlanPayloadSchema>;

/** Normalizes optional/string `disclaimers` fields before strict `LlmPlanPayloadSchema` parsing. */
export function parseStrictLlmPayload(rawObj: unknown): LlmPlanPayload {
  const obj =
    rawObj && typeof rawObj === 'object' ? { ...(rawObj as Record<string, unknown>) } : {};
  if (typeof obj.disclaimers === 'string') {
    obj.disclaimers = [obj.disclaimers];
  } else if (!Array.isArray(obj.disclaimers) || obj.disclaimers.length === 0) {
    obj.disclaimers = ['Not medical advice. Seek medical care for breathlessness or wheeze.'];
  }
  return LlmPlanPayloadSchema.parse(obj);
}

/**
 * Verifies every AQI/PM2.5/weather number cited by the LLM against tool outputs,
 * sanitizes `hackId` references, sorts free actions first, and returns a validated plan
 * or `null` if numeric grounding fails.
 */
export function verifyAndFinalizeLlmPlan(params: {
  llmPayload: LlmPlanPayload;
  provider: 'anthropic' | 'gemini';
  language: Language;
  aq: AirQualitySnapshot;
  receipt: ExposureReceipt;
  hacks: HackEntry[];
  toolsCalled: string[];
}): DailyPlanResponse | null {
  const { llmPayload, provider, language, aq, receipt, hacks, toolsCalled } = params;
  const proseBlob = [
    llmPayload.status.one_line,
    llmPayload.status.right_now,
    llmPayload.why_it_matters,
    llmPayload.receipt_summary,
    llmPayload.tomorrow_tip,
    ...llmPayload.actions.map((a) => `${a.title} ${a.why}`),
  ].join(' ');

  const allowedNums = [
    ...collectExposureGroundingNumbers(aq, receipt),
    aq.currentWeather.tempC,
    aq.currentWeather.windKmh,
  ];
  const weatherNums = collectWeatherGroundingNumbers(aq);
  const grounding = verifyNumericGrounding(proseBlob, allowedNums, {
    weatherNumbers: weatherNums,
  });
  if (!grounding.verified) return null;

  const validHackIds = new Set(hacks.map((h) => h.id));
  const sanitizedActions = llmPayload.actions
    .slice(0, 5)
    .map((a, idx) => {
      const matched = a.hackId && validHackIds.has(a.hackId);
      return {
        ...a,
        id: a.id || `act-${idx + 1}`,
        hackId: matched ? a.hackId : null,
        isGeneralGuidance: !matched,
      };
    })
    .sort((a, b) => COST_ORDER[a.cost_tier] - COST_ORDER[b.cost_tier]);

  return DailyPlanResponseSchema.parse({
    status: llmPayload.status,
    actions: sanitizedActions,
    why_it_matters: llmPayload.why_it_matters,
    receipt: { ...receipt, explanation: llmPayload.receipt_summary },
    receipt_summary: llmPayload.receipt_summary,
    tomorrow_tip: llmPayload.tomorrow_tip,
    disclaimers:
      llmPayload.disclaimers.length > 0 ? llmPayload.disclaimers : getDisclaimers(language),
    meta: {
      provider,
      toolsCalled,
      demoMode: aq.demoMode,
      groundingVerified: true,
      generatedAt: new Date().toISOString(),
      language,
    },
  });
}
