/**
 * Deterministic retrieval-mode assistant response composition using live/demo AQ data,
 * rule-based plan actions, curated home hacks, and TF-IDF guidance citations.
 */
import { indiaAqiCategoryLabel, pm25ToIndiaAqi } from '../exposure.ts';
import type { GuidanceEntry } from '../retrieval.ts';
import type {
  AirQualitySnapshot,
  AssistantSourceItem,
  AssistantWhyItem,
  DailyPlanResponse,
  HackEntry,
  Language,
} from '../types.ts';

/** Converts a guidance corpus entry into the public assistant citation object. */
export function toSourceItem(g: GuidanceEntry): AssistantSourceItem {
  return {
    id: g.id,
    name: g.source,
    url: g.url,
    verified: g.verified,
  };
}

function formatStatusLine(
  lang: Language,
  city: string,
  pm25: number,
  indiaAqi: number,
  categoryLabel: string,
  bestStart: string,
  bestEnd: string,
): string {
  if (lang === 'hi') {
    return `${city} में अभी PM2.5 ${pm25} µg/m³ है (India AQI ${indiaAqi} · ${categoryLabel})। सबसे साफ़ समय ${bestStart}–${bestEnd} है।`;
  }
  if (lang === 'bn') {
    return `${city}-এ এখন PM2.5 ${pm25} µg/m³ (India AQI ${indiaAqi} · ${categoryLabel})। সবচেয়ে নিরাপদ সময় ${bestStart}–${bestEnd}।`;
  }
  return `In ${city}, current PM2.5 is ${pm25} µg/m³ (India AQI ${indiaAqi}, ${categoryLabel}). Today's cleanest outdoor window is ${bestStart}–${bestEnd}.`;
}

function formatActionLine(
  lang: Language,
  topAction: DailyPlanResponse['actions'][number] | undefined,
): string {
  if (!topAction) return '';
  if (lang === 'hi') return `मुख्य कदम: ${topAction.title} (${topAction.time})।`;
  if (lang === 'bn') return `মূল পদক্ষেপ: ${topAction.title} (${topAction.time})।`;
  return `Key plan step: ${topAction.title} (${topAction.time}).`;
}

function formatHackLine(
  lang: Language,
  topHack: HackEntry | undefined,
  topAction: DailyPlanResponse['actions'][number] | undefined,
): string {
  if (!topHack || (topAction && topHack.id === topAction.hackId)) return '';
  if (lang === 'hi') return `उपयोगी उपाय: ${topHack.title} (${topHack.pm25_reduction_range})।`;
  if (lang === 'bn') return `কার্যকর উপায়: ${topHack.title} (${topHack.pm25_reduction_range})।`;
  return `Relevant home tip: ${topHack.title} (${topHack.pm25_reduction_range}).`;
}

function formatGuidanceLine(lang: Language, topGuidance: GuidanceEntry | undefined): string {
  if (!topGuidance) return '';
  if (lang === 'hi') return `${topGuidance.source} के अनुसार: ${topGuidance.summary}`;
  if (lang === 'bn') return `${topGuidance.source} অনুসারে: ${topGuidance.summary}`;
  return `From ${topGuidance.source}: ${topGuidance.summary}`;
}

function buildWhyReasons(params: {
  aq: AirQualitySnapshot;
  indiaAqi: number;
  categoryLabel: string;
  bestStart: string;
  bestEnd: string;
  topHack: HackEntry | undefined;
  matchedGuidance: GuidanceEntry[];
}): AssistantWhyItem[] {
  const { aq, indiaAqi, categoryLabel, bestStart, bestEnd, topHack, matchedGuidance } = params;
  const why: AssistantWhyItem[] = [
    { kind: 'data', ref: `PM2.5 ${aq.pm25} µg/m³ · India AQI ${indiaAqi} (${categoryLabel})` },
    {
      kind: 'rule',
      ref: `Best window ${bestStart}–${bestEnd} (avg ${aq.bestWindow.avgPm25} µg/m³)`,
    },
  ];
  if (topHack) {
    why.push({ kind: 'hack', ref: `${topHack.title} [${topHack.cost_tier}]` });
  }
  for (const g of matchedGuidance.slice(0, 2)) {
    why.push({ kind: 'guidance', ref: g.source });
  }
  return why;
}

/** Composes a deterministic retrieval-mode answer, explanation bullets, and cited sources. */
export function composeRetrievalResponse(params: {
  message: string;
  lang: Language;
  city: string;
  aq: AirQualitySnapshot;
  plan: DailyPlanResponse;
  matchedGuidance: GuidanceEntry[];
  matchedHacks: HackEntry[];
}): {
  answer: string;
  why: AssistantWhyItem[];
  sources: AssistantSourceItem[];
} {
  const { lang, city, aq, plan, matchedGuidance, matchedHacks } = params;
  const indiaAqi = pm25ToIndiaAqi(aq.pm25);
  const categoryLabel = indiaAqiCategoryLabel(indiaAqi);
  const bestStart = `${aq.bestWindow.startHour}:00`;
  const bestEnd = `${aq.bestWindow.endHour}:00`;
  const topAction = plan.actions[0];
  const topGuidance = matchedGuidance[0];
  const topHack = matchedHacks[0];

  const answer = [
    formatStatusLine(lang, city, aq.pm25, indiaAqi, categoryLabel, bestStart, bestEnd),
    formatActionLine(lang, topAction),
    formatHackLine(lang, topHack, topAction),
    formatGuidanceLine(lang, topGuidance),
  ]
    .filter(Boolean)
    .join(' ');

  return {
    answer,
    why: buildWhyReasons({
      aq,
      indiaAqi,
      categoryLabel,
      bestStart,
      bestEnd,
      topHack,
      matchedGuidance,
    }),
    sources: matchedGuidance.map(toSourceItem),
  };
}
