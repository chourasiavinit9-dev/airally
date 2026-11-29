/**
 * Unified server-side LLM provider selector and caller.
 *
 * Rules:
 * - Supports Anthropic Messages API (via native fetch, zero extra dependencies) and Gemini (@google/genai).
 * - Selection via env `LLM_PROVIDER` ("anthropic" | "gemini" | "none"); when unset, picks whichever API key exists
 *   (preferring Anthropic when both keys are set), otherwise "none".
 * - Model names are read strictly from `ANTHROPIC_MODEL` / `GEMINI_MODEL` env vars — never hardcoded.
 * - Enforces one 15s timeout per attempt and one retry on transient failures, returning `{ ok, text, provider }`.
 */
import { GoogleGenAI, Type, type FunctionDeclaration } from '@google/genai';
import { withTimeoutAndRetry } from '../async.ts';
import { logger, summarizeError } from '../logger.ts';
import type { AiStatusPayload } from '../types.ts';

export type { AiStatusPayload };
/** Supported server-side LLM backends (`'none'` forces rule-based/retrieval mode). */
export type LlmProvider = 'anthropic' | 'gemini' | 'none';

/** Discriminated union representing an LLM generation outcome (`ok: true | false`). */
export type LlmResult =
  | {
      readonly ok: true;
      readonly text: string;
      readonly provider: LlmProvider;
    }
  | {
      readonly ok: false;
      readonly text: string;
      readonly provider: LlmProvider;
      readonly error: string;
    };

/** Declarative tool metadata passed to Anthropic and Gemini function-calling APIs. */
export interface ToolSpec {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, { type: 'number' | 'string' | 'boolean'; description?: string }>;
    required?: string[];
  };
}

/** Single prior conversation turn forwarded to conversational assistant calls. */
export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

/** Timeout, retry, and mockable transport/client options for provider unit tests. */
export interface ProviderOptions {
  timeoutMs?: number;
  retries?: number;
  retryDelayMs?: number;
  fetchFn?: typeof fetch;
  geminiClientFactory?: (apiKey: string) => GeminiClientLike;
}

/** Minimal structural surface of the `@google/genai` client used for dependency injection. */
export interface GeminiClientLike {
  models: {
    generateContent(params: Record<string, unknown>): Promise<{
      text?: string;
      candidates?: Array<{ content?: Record<string, unknown> }>;
      functionCalls?: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>;
    }>;
  };
}

/** Default wall-clock timeout (15 s) applied to Gemini and Anthropic SDK calls. */
export const DEFAULT_LLM_TIMEOUT_MS = 15_000;
/** Default retry count after transient LLM timeouts or rate-limit responses. */
export const DEFAULT_LLM_RETRIES = 1;

/**
 * Selects active LLM provider using env `LLM_PROVIDER` and API key presence.
 * Never reveals keys or model names.
 */
export function selectLlmProvider(env: NodeJS.ProcessEnv = process.env): LlmProvider {
  const explicit = env.LLM_PROVIDER?.trim().toLowerCase();
  const hasAnthropic = Boolean(env.ANTHROPIC_API_KEY?.trim());
  const hasGemini = Boolean(env.GEMINI_API_KEY?.trim());

  if (explicit === 'none') return 'none';
  if (explicit === 'anthropic') return hasAnthropic ? 'anthropic' : 'none';
  if (explicit === 'gemini') return hasGemini ? 'gemini' : 'none';

  // Unset or unrecognized explicit override → prefer Anthropic, then Gemini
  if (hasAnthropic) return 'anthropic';
  if (hasGemini) return 'gemini';
  return 'none';
}

/**
 * Safe public status summary for GET /api/ai-status.
 * Only inspects env presence; never exposes keys or model names.
 */
export function getAiStatus(env: NodeJS.ProcessEnv = process.env): AiStatusPayload {
  const provider = selectLlmProvider(env);
  const enabled = provider !== 'none';
  return {
    enabled,
    provider,
    features: {
      planExplainer: enabled,
      roomVision: enabled,
      assistant: enabled,
    },
  };
}

function getCredentialsFor(
  provider: LlmProvider,
  env: NodeJS.ProcessEnv = process.env,
): { apiKey: string; model: string } | null {
  if (provider === 'anthropic') {
    const apiKey = env.ANTHROPIC_API_KEY?.trim();
    const model = env.ANTHROPIC_MODEL?.trim();
    if (!apiKey || !model) return null;
    return { apiKey, model };
  }
  if (provider === 'gemini') {
    const apiKey = env.GEMINI_API_KEY?.trim();
    const model = env.GEMINI_MODEL?.trim();
    if (!apiKey || !model) return null;
    return { apiKey, model };
  }
  return null;
}

function defaultGeminiClient(apiKey: string): GeminiClientLike {
  // SDK boundary cast: adapts the official @google/genai client class onto GeminiClientLike so tests can inject mocks.
  return new GoogleGenAI({ apiKey }) as unknown as GeminiClientLike;
}

function toGeminiFunctionDecls(tools: ToolSpec[]): FunctionDeclaration[] {
  return tools.map((t) => {
    const props: Record<string, { type: Type; description?: string }> = {};
    for (const [k, v] of Object.entries(t.parameters.properties)) {
      props[k] = {
        type: v.type === 'number' ? Type.NUMBER : v.type === 'boolean' ? Type.BOOLEAN : Type.STRING,
        description: v.description,
      };
    }
    return {
      name: t.name,
      description: t.description,
      parameters: {
        type: Type.OBJECT,
        properties: props,
        required: t.parameters.required,
      },
    };
  });
}

async function callAnthropicMessages(
  apiKey: string,
  body: Record<string, unknown>,
  signal: AbortSignal,
  fetchFn: typeof fetch,
): Promise<{
  stop_reason?: string;
  content?: Array<
    | { type: 'text'; text?: string }
    | { type: 'tool_use'; id: string; name: string; input?: Record<string, unknown> }
  >;
}> {
  const resp = await fetchFn('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!resp.ok) {
    throw new Error(`Anthropic HTTP ${resp.status}`);
  }
  return (await resp.json()) as {
    stop_reason?: string;
    content?: Array<
      | { type: 'text'; text?: string }
      | { type: 'tool_use'; id: string; name: string; input?: Record<string, unknown> }
    >;
  };
}

/**
 * Generates plain text / JSON from structured turns using the active provider.
 * Always falls back cleanly (`ok: false`) if unconfigured, timed out, or errored.
 */
export async function generateLlmText(
  params: {
    system: string;
    messages: ChatTurn[];
    maxTokens?: number;
    jsonMode?: boolean;
  } & ProviderOptions,
): Promise<LlmResult> {
  const provider = selectLlmProvider();
  const creds = getCredentialsFor(provider);
  if (!creds) {
    return { ok: false, text: '', provider: 'none', error: 'No configured LLM provider or model' };
  }

  const timeoutMs = params.timeoutMs ?? DEFAULT_LLM_TIMEOUT_MS;
  const retries = params.retries ?? DEFAULT_LLM_RETRIES;
  const retryDelayMs = params.retryDelayMs ?? 200;
  const maxTokens = params.maxTokens ?? 700;
  const fetchFn = params.fetchFn ?? fetch;

  try {
    const text = await withTimeoutAndRetry(
      async (signal) => {
        if (provider === 'anthropic') {
          const data = await callAnthropicMessages(
            creds.apiKey,
            {
              model: creds.model,
              max_tokens: maxTokens,
              system: params.system,
              messages: params.messages.map((m) => ({ role: m.role, content: m.content })),
            },
            signal,
            fetchFn,
          );
          const textPart = data.content?.find(
            (c): c is { type: 'text'; text?: string } => c.type === 'text',
          );
          if (!textPart?.text?.trim()) throw new Error('Empty Anthropic response');
          return textPart.text.trim();
        }

        const ai = (params.geminiClientFactory ?? defaultGeminiClient)(creds.apiKey);
        const contents = params.messages.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        }));
        const config: Record<string, unknown> = {
          systemInstruction: params.system,
          abortSignal: signal,
        };
        if (params.jsonMode) config.responseMimeType = 'application/json';
        const resp = await ai.models.generateContent({
          model: creds.model,
          contents,
          config,
        });
        if (!resp.text?.trim()) throw new Error('Empty Gemini response');
        return resp.text.trim();
      },
      timeoutMs,
      retries,
      retryDelayMs,
    );
    return { ok: true, text, provider };
  } catch (err: unknown) {
    const detail = summarizeError(err);
    if (!process.env.VITEST) {
      logger.warn(`[llm:${provider}] text generation fallback:`, detail);
    }
    return { ok: false, text: '', provider, error: detail };
  }
}

/**
 * Runs a multi-round tool-calling completion through the active provider.
 * Each round obeys the 15s timeout and 1 retry guarantee.
 */
export async function generateLlmWithTools(
  params: {
    system: string;
    userPrompt: string;
    tools: ToolSpec[];
    executeTool: (name: string) => Promise<unknown>;
    maxRounds?: number;
    maxTokens?: number;
  } & ProviderOptions,
): Promise<LlmResult> {
  const provider = selectLlmProvider();
  const creds = getCredentialsFor(provider);
  if (!creds) {
    return { ok: false, text: '', provider: 'none', error: 'No configured LLM provider or model' };
  }

  const timeoutMs = params.timeoutMs ?? DEFAULT_LLM_TIMEOUT_MS;
  const retries = params.retries ?? DEFAULT_LLM_RETRIES;
  const retryDelayMs = params.retryDelayMs ?? 200;
  const maxRounds = params.maxRounds ?? 5;
  const maxTokens = params.maxTokens ?? 1600;
  const fetchFn = params.fetchFn ?? fetch;

  try {
    if (provider === 'anthropic') {
      const anthropicTools = params.tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters,
      }));
      const messages: Array<{ role: 'user' | 'assistant'; content: unknown }> = [
        { role: 'user', content: params.userPrompt },
      ];

      for (let round = 0; round < maxRounds; round++) {
        const data = await withTimeoutAndRetry(
          (signal) =>
            callAnthropicMessages(
              creds.apiKey,
              {
                model: creds.model,
                max_tokens: maxTokens,
                system: params.system,
                tools: anthropicTools,
                messages,
              },
              signal,
              fetchFn,
            ),
          timeoutMs,
          retries,
          retryDelayMs,
        );

        const blocks = data.content ?? [];
        const toolUses = blocks.filter(
          (
            b,
          ): b is { type: 'tool_use'; id: string; name: string; input?: Record<string, unknown> } =>
            b.type === 'tool_use',
        );

        if (toolUses.length > 0) {
          messages.push({ role: 'assistant', content: blocks });
          const results = [];
          for (const tu of toolUses) {
            const out = await params.executeTool(tu.name);
            results.push({
              type: 'tool_result',
              tool_use_id: tu.id,
              content: JSON.stringify(out),
            });
          }
          messages.push({ role: 'user', content: results });
          continue;
        }

        const textBlock = blocks.find(
          (b): b is { type: 'text'; text?: string } => b.type === 'text',
        );
        if (textBlock?.text?.trim()) {
          return { ok: true, text: textBlock.text.trim(), provider };
        }
        return { ok: false, text: '', provider, error: 'No text returned' };
      }
      return { ok: false, text: '', provider, error: 'Max tool rounds exceeded' };
    }

    // Gemini tool loop
    const ai = (params.geminiClientFactory ?? defaultGeminiClient)(creds.apiKey);
    const functionDeclarations = toGeminiFunctionDecls(params.tools);
    const contents: Array<Record<string, unknown>> = [
      { role: 'user', parts: [{ text: params.userPrompt }] },
    ];

    for (let round = 0; round < maxRounds; round++) {
      const response = await withTimeoutAndRetry(
        (signal) =>
          ai.models.generateContent({
            model: creds.model,
            contents,
            config: {
              systemInstruction: params.system,
              tools: [{ functionDeclarations }],
              abortSignal: signal,
            },
          }),
        timeoutMs,
        retries,
        retryDelayMs,
      );

      const candidateContent = response.candidates?.[0]?.content;
      const calls = response.functionCalls;
      if (calls && calls.length > 0 && candidateContent) {
        contents.push(candidateContent);
        const responseParts = [];
        for (const call of calls) {
          const fnName = call.name ?? '';
          const out = await params.executeTool(fnName);
          responseParts.push({
            functionResponse: {
              id: call.id,
              name: fnName,
              response: { result: out },
            },
          });
        }
        contents.push({ role: 'user', parts: responseParts });
        continue;
      }

      if (response.text?.trim()) {
        return { ok: true, text: response.text.trim(), provider };
      }
      return { ok: false, text: '', provider, error: 'No text returned' };
    }

    return { ok: false, text: '', provider, error: 'Max tool rounds exceeded' };
  } catch (err: unknown) {
    const detail = summarizeError(err);
    if (!process.env.VITEST) {
      logger.warn(`[llm:${provider}] tool-calling fallback:`, detail);
    }
    return { ok: false, text: '', provider, error: detail };
  }
}

/**
 * Runs vision analysis on a base64-encoded JPEG/PNG using the active provider.
 * Obeys the 15s timeout and 1 retry contract.
 */
export async function generateLlmVision(
  params: {
    base64Data: string;
    mimeType: 'image/jpeg' | 'image/png';
    prompt: string;
    maxTokens?: number;
  } & ProviderOptions,
): Promise<LlmResult> {
  const provider = selectLlmProvider();
  const creds = getCredentialsFor(provider);
  if (!creds) {
    return { ok: false, text: '', provider: 'none', error: 'No configured LLM provider or model' };
  }

  const timeoutMs = params.timeoutMs ?? DEFAULT_LLM_TIMEOUT_MS;
  const retries = params.retries ?? DEFAULT_LLM_RETRIES;
  const retryDelayMs = params.retryDelayMs ?? 200;
  const maxTokens = params.maxTokens ?? 800;
  const fetchFn = params.fetchFn ?? fetch;

  try {
    const text = await withTimeoutAndRetry(
      async (signal) => {
        if (provider === 'anthropic') {
          const data = await callAnthropicMessages(
            creds.apiKey,
            {
              model: creds.model,
              max_tokens: maxTokens,
              messages: [
                {
                  role: 'user',
                  content: [
                    {
                      type: 'image',
                      source: {
                        type: 'base64',
                        media_type: params.mimeType,
                        data: params.base64Data,
                      },
                    },
                    { type: 'text', text: params.prompt },
                  ],
                },
              ],
            },
            signal,
            fetchFn,
          );
          const textPart = data.content?.find(
            (c): c is { type: 'text'; text?: string } => c.type === 'text',
          );
          if (!textPart?.text?.trim()) throw new Error('Empty Anthropic vision response');
          return textPart.text.trim();
        }

        const ai = (params.geminiClientFactory ?? defaultGeminiClient)(creds.apiKey);
        const response = await ai.models.generateContent({
          model: creds.model,
          contents: {
            parts: [
              { inlineData: { mimeType: params.mimeType, data: params.base64Data } },
              { text: params.prompt },
            ],
          },
          config: {
            abortSignal: signal,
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
        if (!response.text?.trim()) throw new Error('Empty Gemini vision response');
        return response.text.trim();
      },
      timeoutMs,
      retries,
      retryDelayMs,
    );
    return { ok: true, text, provider };
  } catch (err: unknown) {
    const detail = summarizeError(err);
    if (!process.env.VITEST) {
      logger.warn(`[llm:${provider}] vision analysis fallback:`, detail);
    }
    return { ok: false, text: '', provider, error: detail };
  }
}
