/**
 * Shared LRU response cache and allowlisted upstream HTTPS JSON fetcher
 * with strict timeouts and bounded retries for Open-Meteo, OpenAQ, and Nominatim.
 */
import type { z } from 'zod';
import { withTimeoutAndRetry } from './async.ts';
import {
  DEFAULT_CACHE_TTL_MS,
  DEFAULT_UPSTREAM_TIMEOUT_MS,
  UPSTREAM_RETRY_DELAY_MS,
} from './constants.ts';
import { LruCache } from './lruCache.ts';

const LRU_MAX_ENTRIES = 500;
const store = new LruCache<unknown>(LRU_MAX_ENTRIES, DEFAULT_CACHE_TTL_MS);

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
export function cacheSet<T>(key: string, value: T, ttlMs = DEFAULT_CACHE_TTL_MS): void {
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
 * Fetches an allowlisted upstream JSON endpoint with a strict timeout and bounded retries.
 */
export async function fetchJsonWithTimeoutRetry(
  urlStr: string,
  init: RequestInit = {},
  timeoutMs = DEFAULT_UPSTREAM_TIMEOUT_MS,
  retries = 1,
): Promise<unknown> {
  const parsed = new URL(urlStr);
  if (parsed.protocol !== 'https:' || !ALLOWED_EXTERNAL_HOSTS.has(parsed.hostname)) {
    throw new Error(`Blocked upstream host: ${parsed.hostname}`);
  }

  return withTimeoutAndRetry(
    async (signal) => {
      const response = await fetch(parsed.toString(), { ...init, signal });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} from ${parsed.hostname}`);
      }
      return await response.json();
    },
    timeoutMs,
    retries,
    UPSTREAM_RETRY_DELAY_MS,
  );
}
