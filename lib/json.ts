/**
 * Shared JSON extraction and Zod-validated parsing helpers.
 * Consolidates LLM response unwrapping and safe storage deserialisation.
 */
import type { z } from 'zod';

/** Runtime type guard for non-null plain object records. */
export function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

/**
 * Extracts and parses the outermost `{ ... }` JSON object from raw LLM prose,
 * tolerating optional markdown code fences and surrounding commentary.
 * @throws {Error} When no `{ ... }` delimiters exist or the slice is invalid JSON.
 */
export function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1) {
    throw new Error('No JSON object found in LLM response');
  }
  return JSON.parse(candidate.slice(start, end + 1));
}

/**
 * Parses a JSON string and validates it against a Zod schema without throwing.
 * Returns `null` if JSON syntax is invalid or schema validation fails.
 */
export function safeJsonParse<T>(raw: string, schema: z.ZodType<T>): T | null {
  try {
    const rawParsed: unknown = JSON.parse(raw);
    const parsed = schema.safeParse(rawParsed);
    return parsed.success ? parsed.data : null;
  } catch {
    // Malformed JSON is converted into a typed `null` fallback for safe storage readers.
    return null;
  }
}
