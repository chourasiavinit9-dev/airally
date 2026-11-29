/**
 * Assistant request orchestrator managing LRU caching, in-flight coalescing, safety gate checks,
 * TF-IDF retrieval context loading, and LLM-with-fallback response assembly.
 */
import { ASSISTANT_CACHE_TTL_MS } from '../constants.ts';
import { getAirQualityAndForecast, getFilteredHacks } from '../data-tools.ts';
import { calculateExposureReceipt } from '../exposure.ts';
import { makeCacheKey } from '../hash.ts';
import { selectLlmProvider, type ProviderOptions } from '../llm/provider.ts';
import { LruCache, withCoalescing } from '../lruCache.ts';
import { buildRuleBasedPlan } from '../plan-engine.ts';
import { loadGuidanceEntries, retrieveContextMatches } from '../retrieval.ts';
import type {
  AirQualitySnapshot,
  AssistantResponsePayload,
  AssistantSourceItem,
  AssistantWhyItem,
  Language,
} from '../types.ts';
import { tryLlmGroundedAnswer } from './llmAnswering.ts';
import { composeRetrievalResponse, toSourceItem } from './retrievalResponse.ts';
import {
  AssistantRequestSchema,
  detectMedicalRedFlag,
  isPromptInjectionAttempt,
  isWithinSupportedScope,
  type ParsedAssistantRequest,
} from './safety.ts';
import {
  getDisclaimer,
  injectionRefusalAnswer,
  redFlagAnswer,
  unsupportedAnswer,
} from './templates.ts';

/** Optional dependency overrides for injecting mock LLM/air-quality fetchers in tests. */
export interface AssistantDependencies {
  providerOptions?: ProviderOptions;
  fetchAirQuality?: (
    lat: number,
    lng: number,
    opts?: { forceDemo?: boolean },
  ) => Promise<AirQualitySnapshot>;
}

const ASSISTANT_CACHE_MAX_ENTRIES = 100;
const assistantCache = new LruCache<AssistantResponsePayload>(
  ASSISTANT_CACHE_MAX_ENTRIES,
  ASSISTANT_CACHE_TTL_MS,
);
const inflightAssistant = new Map<string, Promise<AssistantResponsePayload>>();

/** Clears the in-memory assistant response cache (intended for unit tests). */
export function clearAssistantCache(): void {
  assistantCache.clear();
  inflightAssistant.clear();
}

function buildRetrievalPayload(params: {
  answer: string;
  why: AssistantWhyItem[];
  sources: AssistantSourceItem[];
  isLive: boolean;
  updatedAt: string;
  disclaimer: string;
}): AssistantResponsePayload {
  return {
    answer: params.answer,
    reply: params.answer,
    why: params.why,
    sources: params.sources,
    mode: 'retrieval',
    isLive: params.isLive,
    updatedAt: params.updatedAt,
    disclaimer: params.disclaimer,
  };
}

function checkPreLlmSafetyGate(
  message: string,
  lang: Language,
  meta: { isLive: boolean; updatedAt: string; disclaimer: string },
): AssistantResponsePayload | null {
  // 1. Deterministic red-flag clinical gate — NEVER invokes LLM
  if (detectMedicalRedFlag(message)) {
    const emergencyGuidance = loadGuidanceEntries().filter((g) =>
      ['who-asthma-triggers', 'who-ambient-burden'].includes(g.id),
    );
    return buildRetrievalPayload({
      answer: redFlagAnswer(lang),
      why: [{ kind: 'rule', ref: 'Deterministic emergency symptom safety check (EN/HI/BN)' }],
      sources: emergencyGuidance.map(toSourceItem),
      ...meta,
    });
  }

  // 2. Prompt-injection refusal — keeps behavior unchanged, never leaks system prompt
  if (isPromptInjectionAttempt(message)) {
    return buildRetrievalPayload({
      answer: injectionRefusalAnswer(lang),
      why: [{ kind: 'rule', ref: 'Prompt isolation guard (user text treated as data only)' }],
      sources: [],
      ...meta,
    });
  }

  return null;
}

function buildAssistantCacheKey(
  parsed: ParsedAssistantRequest,
  lang: Language,
  lat: number,
  lng: number,
  aq: AirQualitySnapshot,
  activeProvider: string,
): string {
  return makeCacheKey('assistant', {
    message: parsed.message.toLowerCase(),
    history: parsed.history,
    lang,
    city: parsed.profile.city,
    lat: Math.round(lat * 1000) / 1000,
    lng: Math.round(lng * 1000) / 1000,
    demo: parsed.forceDemo,
    aqTs: aq.timestamp,
    pm25: aq.pm25,
    provider: activeProvider,
  });
}

function prepareRetrievalContext(
  parsed: ParsedAssistantRequest,
  lang: Language,
  aq: AirQualitySnapshot,
) {
  const receipt = calculateExposureReceipt(parsed.profile, aq.hourly);
  const hacks = getFilteredHacks(parsed.profile);
  const plan = buildRuleBasedPlan(
    { ...parsed.profile, language: lang },
    aq,
    receipt,
    hacks,
    ['get_air_quality', 'get_forecast', 'calc_exposure', 'get_hacks'],
    'india',
  );
  const retrieved = retrieveContextMatches(parsed.message, { guidanceTopK: 3, hacksTopK: 2 });
  const matchedGuidance = retrieved.guidance.map((g) => g.item);
  const matchedHacks = retrieved.hacks.map((h) => h.item);
  const hasMatch = retrieved.guidance.length > 0 || retrieved.hacks.length > 0;
  const fallbackGuidance =
    matchedGuidance.length > 0 ? matchedGuidance : loadGuidanceEntries().slice(0, 2);

  return { receipt, plan, hasMatch, fallbackGuidance, matchedHacks };
}

async function computeAssistantAnswer(params: {
  parsed: ParsedAssistantRequest;
  lang: Language;
  aq: AirQualitySnapshot;
  activeProvider: string;
  useCache: boolean;
  cacheKey: string;
  meta: { isLive: boolean; updatedAt: string; disclaimer: string };
  providerOptions?: ProviderOptions;
}): Promise<AssistantResponsePayload> {
  const { parsed, lang, aq, activeProvider, useCache, cacheKey, meta, providerOptions } = params;
  const ctx = prepareRetrievalContext(parsed, lang, aq);

  if (!isWithinSupportedScope(parsed.message, ctx.hasMatch)) {
    return buildRetrievalPayload({
      answer: unsupportedAnswer(lang),
      why: [{ kind: 'rule', ref: 'Unsupported question / outside AirAlly context boundary' }],
      sources: [],
      ...meta,
    });
  }

  const retrievalFallback = composeRetrievalResponse({
    message: parsed.message,
    lang,
    city: parsed.profile.city,
    aq,
    plan: ctx.plan,
    matchedGuidance: ctx.fallbackGuidance,
    matchedHacks: ctx.matchedHacks,
  });

  if (activeProvider === 'none') {
    return buildRetrievalPayload({ ...retrievalFallback, ...meta });
  }

  const llmPayload = await tryLlmGroundedAnswer({
    message: parsed.message,
    history: parsed.history,
    lang,
    city: parsed.profile.city,
    aq,
    receipt: ctx.receipt,
    plan: ctx.plan,
    fallbackGuidance: ctx.fallbackGuidance,
    matchedHacks: ctx.matchedHacks,
    retrievalFallback,
    ...meta,
    providerOptions,
  });
  if (llmPayload) {
    if (useCache) assistantCache.set(cacheKey, llmPayload);
    return llmPayload;
  }

  return buildRetrievalPayload({ ...retrievalFallback, ...meta });
}

/**
 * Handles a parsed `/api/assistant` request end-to-end with safety gates,
 * retrieval context, optional grounded LLM wording, and fallback.
 * Identical live requests share a 2-minute FNV-1a LRU cache and request coalescing.
 */
export async function answerWithAssistant(
  rawInput: unknown,
  deps?: AssistantDependencies,
): Promise<AssistantResponsePayload> {
  const parsed = AssistantRequestSchema.parse(rawInput);
  const lang: Language = parsed.lang ?? parsed.profile.language;
  const lat = parsed.lat ?? parsed.profile.lat;
  const lng = parsed.lng ?? parsed.profile.lng;

  const getAq = deps?.fetchAirQuality ?? getAirQualityAndForecast;
  const aq = await getAq(lat, lng, { forceDemo: parsed.forceDemo });
  const meta = {
    isLive: !aq.demoMode,
    updatedAt: aq.timestamp,
    disclaimer: getDisclaimer(lang),
  };

  const gateResponse = checkPreLlmSafetyGate(parsed.message, lang, meta);
  if (gateResponse) return gateResponse;

  const useCache = !deps?.providerOptions;
  const activeProvider = selectLlmProvider();
  const cacheKey = buildAssistantCacheKey(parsed, lang, lat, lng, aq, activeProvider);

  if (useCache) {
    const hit = assistantCache.get(cacheKey);
    if (hit) return hit;
  }

  const run = () =>
    computeAssistantAnswer({
      parsed,
      lang,
      aq,
      activeProvider,
      useCache,
      cacheKey,
      meta,
      providerOptions: deps?.providerOptions,
    });

  return useCache ? withCoalescing(inflightAssistant, cacheKey, run) : run();
}
