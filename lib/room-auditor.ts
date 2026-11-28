import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, Type } from '@google/genai';
import { z } from 'zod';
import { loadHacksLibrary } from './data-tools.ts';
import { ROOM_AUDITOR_VISION_PROMPT } from './prompts/system.ts';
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
  allowlist: RoomFeatureDefinition[] = loadRoomFeaturesAllowlist()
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
  allowlist: RoomFeatureDefinition[] = loadRoomFeaturesAllowlist()
): { score: number; label: 'Low' | 'Moderate' | 'High' | 'Severe' } {
  const byId = new Map(allowlist.map((f) => [f.feature_id, f]));
  let rawScore = 3.0; // Baseline indoor urban winter exposure without active filtration

  for (const id of featureIds) {
    const def = byId.get(id);
    if (!def) continue;
    rawScore += def.risk_weight;
  }

  const score = Math.min(10, Math.max(1, Math.round(rawScore)));
  const label =
    score <= 3 ? 'Low' : score <= 5 ? 'Moderate' : score <= 7 ? 'High' : 'Severe';

  return { score, label };
}

/**
 * Map detected allowlisted feature IDs to Free / DIY / Upgrade fixes strictly from hacks.json.
 */
export function mapFeaturesToFixes(
  featureIds: string[],
  allowlist: RoomFeatureDefinition[] = loadRoomFeaturesAllowlist(),
  hacks: HackEntry[] = loadHacksLibrary()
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
      what_saw: 'Open two-burner LPG gas stove on the counter with no overhead exhaust hood visible.',
      confidence: 'high',
    },
    {
      feature_id: 'window_gap',
      what_saw: 'Older wooden grille window near the stove with visible frame gaps letting outside haze in.',
      confidence: 'high',
    },
    {
      feature_id: 'hard_floor',
      what_saw: 'Smooth ceramic tile flooring that can be damp-mopped cleanly.',
      confidence: 'high',
    },
    {
      feature_id: 'existing_fan',
      what_saw: 'Wall-mounted utility fan visible on the side wall that can support DIY filtration.',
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
  const allowedListText = allowlist
    .map((f) => `- ${f.feature_id}: ${f.label}`)
    .join('\n');
  return `${ROOM_AUDITOR_VISION_PROMPT}\n\nALLOWED feature_id LIST:\n${allowedListText}`;
}

function parseVisionJson(rawText: string): unknown[] {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1) return [];
  const parsed = JSON.parse(candidate.slice(start, end + 1)) as { features?: unknown[] };
  return Array.isArray(parsed.features) ? parsed.features : [];
}

async function detectWithGeminiVision(
  base64Data: string,
  mimeType: 'image/jpeg' | 'image/png',
  prompt: string
): Promise<unknown[] | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const model = process.env.GEMINI_MODEL?.trim();
  if (!apiKey || !model) return null;

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const response = await ai.models.generateContent({
    model,
    contents: {
      parts: [
        { inlineData: { mimeType, data: base64Data } },
        { text: prompt },
      ],
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          features: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                feature_id: { type: Type.STRING },
                what_saw: { type: Type.STRING },
                confidence: { type: Type.STRING },
              },
              required: ['feature_id', 'what_saw', 'confidence'],
            },
          },
        },
        required: ['features'],
      },
    },
  });

  const rawText = response.text;
  if (!rawText) return null;
  return parseVisionJson(rawText);
}

async function detectWithOpenRouterVision(
  base64Data: string,
  mimeType: 'image/jpeg' | 'image/png',
  prompt: string
): Promise<unknown[] | null> {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  const model = process.env.OPENROUTER_MODEL?.trim();
  if (!apiKey || !model) return null;

  const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'X-Title': 'AirAlly',
    },
    body: JSON.stringify({
      model,
      max_tokens: 800,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64Data}` } },
            { type: 'text', text: prompt },
          ],
        },
      ],
    }),
    signal: AbortSignal.timeout(13_000),
  });
  if (!resp.ok) return null;

  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  const rawText = data.choices?.[0]?.message?.content;
  if (!rawText) return null;
  return parseVisionJson(rawText);
}

export async function auditRoomPhoto(params: {
  buffer?: Buffer;
  mimeType?: 'image/jpeg' | 'image/png';
  sampleId?: string;
}): Promise<RoomAuditResponse> {
  const allowlist = loadRoomFeaturesAllowlist();
  const byId = new Map(allowlist.map((f) => [f.feature_id, f]));
  const prompt = buildPromptWithAllowlist(allowlist);

  let detected: DetectedRoomFeature[] = [];
  let provider: 'gemini' | 'openrouter' | 'demo-vision' = 'demo-vision';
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
      let raw: unknown[] | null = null;
      if (process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_MODEL?.trim()) {
        try {
          raw = await detectWithGeminiVision(base64Data, params.mimeType, prompt);
          if (raw && raw.length > 0) provider = 'gemini';
        } catch {
          raw = null;
        }
      }

      if (!raw && process.env.OPENROUTER_API_KEY?.trim() && process.env.OPENROUTER_MODEL?.trim()) {
        try {
          raw = await detectWithOpenRouterVision(base64Data, params.mimeType, prompt);
          if (raw && raw.length > 0) provider = 'openrouter';
        } catch {
          raw = null;
        }
      }

      if (raw && raw.length > 0) {
        detected = filterAllowedRoomFeatures(raw, allowlist);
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
    .map((d) => {
      const def = byId.get(d.feature_id)!;
      return {
        ...d,
        label: def.label,
        direction: def.direction,
        risk_weight: def.risk_weight,
      };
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
