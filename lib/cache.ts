import type { z } from 'zod';
import { LruCache } from './lruCache.ts';

const DEFAULT_TTL_MS = 12 * 60 * 1000; // 12 minutes

const store = new LruCache<unknown>(500, DEFAULT_TTL_MS);

/**
 * Retrieves a cached value by key, optionally validating against a Zod schema.
 * Returns `null` on miss, TTL expiry, or schema mismatch.
 */
export function cacheGet<T>(key: string, schema?: z.ZodType<T>): T | null {
  const raw = store.get(key);
  if (raw === null) return null;
  if (schema) {
    const parsed = schema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  }
  return raw as T;
}

/** Stores a value in the shared LRU cache with an optional custom TTL (default 12 min). */
export function cacheSet<T>(key: string, value: T, ttlMs = DEFAULT_TTL_MS): void {
  store.set(key, value, ttlMs);
}

const ALLOWED_EXTERNAL_HOSTS = new Set([
  'api.open-meteo.com',
  'air-quality-api.open-meteo.com',
  'geocoding-api.open-meteo.com',
  'api.openaq.org',
  'nominatim.openstreetmap.org',
]);

/**
 * Fetches an allowlisted upstream JSON endpoint with a strict 5s timeout and 1 retry.
 */
export async function fetchJsonWithTimeoutRetry(
  urlStr: string,
  init: RequestInit = {},
  timeoutMs = 5000,
  retries = 1,
): Promise<unknown> {
  const parsed = new URL(urlStr);
  if (parsed.protocol !== 'https:' || !ALLOWED_EXTERNAL_HOSTS.has(parsed.hostname)) {
    throw new Error(`Blocked upstream host: ${parsed.hostname}`);
  }

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(parsed.toString(), {
        ...init,
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} from ${parsed.hostname}`);
      }
      return await response.json();
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Upstream fetch failed');
}
