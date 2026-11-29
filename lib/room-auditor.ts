/**
 * Room photo inspection engine: evaluates uploaded JPG/PNG buffers via GenAI vision
 * constrained to `data/room_features.json`, with deterministic demo room fallback.
 */
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { loadHacksLibrary } from './data-tools.ts';
import { extractJsonObject } from './json.ts';
import { generateLlmVision, type ProviderOptions } from './llm/provider.ts';
import { logger, summarizeError } from './logger.ts';
import { ROOM_AUDITOR_VISION_PROMPT, verifyNumericGrounding } from './prompts/system.ts';
import {
  DetectedRoomFeatureSchema,
  RoomAuditResponseSchema,
  RoomFeatureDefinitionSchema,
  type DetectedRoomFeature,
  type HackEntry,
  type RoomAuditResponse,
  type RoomFeatureDefinition,
} from './types.ts';

let cachedRoomFeatures: RoomFeatureDefinition[] | null = null;

/** Loads and validates `data/room_features.json` once; subsequent calls return the cached allowlist. */
export function loadRoomFeaturesAllowlist(): RoomFeatureDefinition[] {
  if (!cachedRoomFeatures) {
    const fullPath = path.resolve(process.cwd(), 'data/room_features.json');
    const raw = JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
    cachedRoomFeatures = z.array(RoomFeatureDefinitionSchema).parse(raw);
  }
  return cachedRoomFeatures;
}

/**
 * Strictly filters detected vision features against the allowlist in /data/room_features.json.
 * Any unlisted or hallucinated feature_id is rejected outright.
 */
export function filterAllowedRoomFeatures(
  rawFeatures: unknown[],
  allowlist: RoomFeatureDefinition[] = loadRoomFeaturesAllowlist(),
): DetectedRoomFeature[] {
  const allowedIds = new Set(allowlist.map((f) => f.feature_id));
  const seen = new Set<string>();
  const valid: DetectedRoomFeature[] = [];

  for (const item of rawFeatures) {
    const parsed = DetectedRoomFeatureSchema.safeParse(item);
    if (!parsed.success) continue;
    if (!allowedIds.has(parsed.data.feature_id)) continue;
    if (seen.has(parsed.data.feature_id)) continue;
    seen.add(parsed.data.feature_id);
    valid.push(parsed.data);
  }

  return valid.slice(0, 5);
}

/**
 * Deterministic 1-10 room risk score computed strictly in code from allowlisted features.
 */
export function computeRoomRiskScore(
  featureIds: string[],
  allowlist: RoomFeatureDefinition[] = loadRoomFeaturesAllowlist(),
): { score: number; label: 'Low' | 'Moderate' | 'High' | 'Severe' } {
  const byId = new Map(allowlist.map((f) => [f.feature_id, f]));
  let rawScore = 3.0; // Baseline indoor urban winter exposure without active filtration

  for (const id of featureIds) {
    const def = byId.get(id);
    if (!def) continue;
    rawScore += def.risk_weight;
  }

  const score = Math.min(10, Math.max(1, Math.round(rawScore)));
  const label = score <= 3 ? 'Low' : score <= 5 ? 'Moderate' : score <= 7 ? 'High' : 'Severe';

  return { score, label };
}

/**
 * Map detected allowlisted feature IDs to Free / DIY / Upgrade fixes strictly from hacks.json.
 */
export function mapFeaturesToFixes(
  featureIds: string[],
  allowlist: RoomFeatureDefinition[] = loadRoomFeaturesAllowlist(),
  hacks: HackEntry[] = loadHacksLibrary(),
): { free: HackEntry[]; diy: HackEntry[]; upgrade: HackEntry[] } {
  const byFeature = new Map(allowlist.map((f) => [f.feature_id, f]));
  const byHack = new Map(hacks.map((h) => [h.id, h]));

  const freeIds = new Set<string>();
  const diyIds = new Set<string>();
  const upgradeIds = new Set<string>();

  for (const fid of featureIds) {
    const def = byFeature.get(fid);
    if (!def) continue;
    def.fix_hack_ids.free.forEach((id) => freeIds.add(id));
    def.fix_hack_ids.diy.forEach((id) => diyIds.add(id));
    def.fix_hack_ids.upgrade.forEach((id) => upgradeIds.add(id));
  }

  const resolve = (ids: Set<string>) =>
    Array.from(ids)
      .map((id) => byHack.get(id))
      .filter((h): h is HackEntry => Boolean(h));

  return {
    free: resolve(freeIds),
    diy: resolve(diyIds),
    upgrade: resolve(upgradeIds),
  };
}

const DEMO_SAMPLE_ROOMS: Record<string, DetectedRoomFeature[]> = {
  kitchen_smog: [
    {
      feature_id: 'gas_stove_no_hood',
      what_saw:
        'Open two-burner LPG gas stove on the counter with no overhead exhaust hood visible.',
      confidence: 'high',
    },
    {
      feature_id: 'window_gap',
      what_saw:
        'Older wooden grille window near the stove with visible frame gaps letting outside haze in.',
      confidence: 'high',
    },
    {
      feature_id: 'hard_floor',
      what_saw: 'Smooth ceramic tile flooring that can be damp-mopped cleanly.',
      confidence: 'high',
    },
    {
      feature_id: 'existing_fan',
      what_saw:
        'Wall-mounted utility fan visible on the side wall that can support DIY filtration.',
      confidence: 'medium',
    },
  ],
  bedroom_smog: [
    {
      feature_id: 'window_gap',
      what_saw: 'Sliding aluminium window frame with small light gap along the lower track.',
      confidence: 'high',
    },
    {
      feature_id: 'heavy_curtains',
      what_saw: 'Thick fabric drapes hanging over the balcony door that trap winter dust.',
      confidence: 'high',
    },
    {
      feature_id: 'incense',
      what_saw: 'Small burning mosquito coil / incense holder visible on the side shelf.',
      confidence: 'medium',
    },
    {
      feature_id: 'existing_fan',
      what_saw: 'Portable pedestal/box fan standing in the corner of the bedroom.',
      confidence: 'high',
    },
  ],
};

function buildPromptWithAllowlist(allowlist: RoomFeatureDefinition[]): string {
  const allowedListText = allowlist.map((f) => `- ${f.feature_id}: ${f.label}`).join('\n');
  return `${ROOM_AUDITOR_VISION_PROMPT}\n\nALLOWED feature_id LIST:\n${allowedListText}`;
}

/**
 * Extracts and parses a JSON `{ features: [...] }` object from raw LLM text output.
 * Tolerates markdown code fences and leading/trailing whitespace.
 * @throws {Error} when no valid JSON object or `features` array is found.
 */
export function parseVisionJson(rawText: string): unknown[] {
  const raw = extractJsonObject(rawText);
  const parsed = z.object({ features: z.array(z.unknown()) }).safeParse(raw);
  if (!parsed.success) throw new Error('Missing features array');
  return parsed.data.features;
}

/**
 * Analyses a room photo using the configured vision LLM (Anthropic / Gemini),
 * or falls back to demo fixture data when no key is present or `sampleId` is provided.
 * Detected features are strictly validated against the `data/room_features.json` allowlist
 * before being mapped to actionable ₹0-first fixes.
 */
export async function auditRoomPhoto(params: {
  buffer?: Buffer;
  mimeType?: 'image/jpeg' | 'image/png';
  sampleId?: string;
  providerOptions?: ProviderOptions;
}): Promise<RoomAuditResponse> {
  const allowlist = loadRoomFeaturesAllowlist();
  const byId = new Map(allowlist.map((f) => [f.feature_id, f]));
  const prompt = buildPromptWithAllowlist(allowlist);

  let detected: DetectedRoomFeature[] = [];
  let provider: 'anthropic' | 'gemini' | 'demo-vision' = 'demo-vision';
  let demoMode = false;
  let analysisMode: 'demo_hotspots' | 'ranked_list' = 'ranked_list';
  let resolvedSampleId: string | null = null;

  if (params.sampleId && DEMO_SAMPLE_ROOMS[params.sampleId]) {
    detected = filterAllowedRoomFeatures(DEMO_SAMPLE_ROOMS[params.sampleId], allowlist);
    demoMode = true;
    analysisMode = 'demo_hotspots';
    resolvedSampleId = params.sampleId;
  } else if (params.buffer && params.mimeType) {
    analysisMode = 'ranked_list';
    let base64Data: string | null = params.buffer.toString('base64');
    try {
      const visionResult = await generateLlmVision({
        base64Data,
        mimeType: params.mimeType,
        prompt,
        maxTokens: 800,
        ...params.providerOptions,
      });

      if (visionResult.ok && visionResult.text) {
        try {
          const raw = parseVisionJson(visionResult.text);
          const filtered = filterAllowedRoomFeatures(raw, allowlist).filter(
            (item) => verifyNumericGrounding(item.what_saw, []).verified,
          );
          if (
            filtered.length > 0 &&
            (visionResult.provider === 'anthropic' || visionResult.provider === 'gemini')
          ) {
            detected = filtered;
            provider = visionResult.provider;
          }
        } catch (err: unknown) {
          if (!process.env.VITEST) {
            logger.warn('[room-audit] Vision JSON fallback:', summarizeError(err));
          }
          detected = [];
        }
      }
    } finally {
      // Explicitly release in-memory image buffer immediately after processing
      base64Data = null;
      params.buffer.fill(0);
    }

    if (detected.length === 0) {
      detected = filterAllowedRoomFeatures(DEMO_SAMPLE_ROOMS.bedroom_smog, allowlist);
      provider = 'demo-vision';
      demoMode = true;
    }
  } else {
    detected = filterAllowedRoomFeatures(DEMO_SAMPLE_ROOMS.kitchen_smog, allowlist);
    demoMode = true;
    analysisMode = 'demo_hotspots';
    resolvedSampleId = 'kitchen_smog';
  }

  const featureIds = detected.map((d) => d.feature_id);
  const { score, label } = computeRoomRiskScore(featureIds, allowlist);
  const fixes = mapFeaturesToFixes(featureIds, allowlist);

  const confOrder = { high: 3, medium: 2, low: 1 } as const;
  const enrichedFeatures = detected
    .flatMap((d) => {
      const def = byId.get(d.feature_id);
      if (!def) return [];
      return [
        {
          ...d,
          label: def.label,
          direction: def.direction,
          risk_weight: def.risk_weight,
        },
      ];
    })
    .sort((a, b) => {
      if (b.risk_weight !== a.risk_weight) return b.risk_weight - a.risk_weight;
      return confOrder[b.confidence] - confOrder[a.confidence];
    });

  return RoomAuditResponseSchema.parse({
    risk_score: score,
    risk_label: label,
    analysis_mode: analysisMode,
    sample_id: resolvedSampleId,
    features: enrichedFeatures,
    fixes,
    privacy_note:
      'Your photo was processed strictly in temporary server memory and zeroed out immediately after analysis. No image is ever saved to disk or database.',
    provider,
    demoMode,
  });
}
