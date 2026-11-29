/**
 * Shared cache, coalescing, HTTP fetch, warning-log, and Haversine distance helpers
 * for server-side environmental data fetchers under `lib/data-tools/`.
 */
import { cacheGet, cacheSet, fetchJsonWithTimeoutRetry } from '../cache.ts';
import { EARTH_RADIUS_KM } from '../constants.ts';
import { makeCacheKey } from '../hash.ts';
import { logger, summarizeError } from '../logger.ts';
import { withCoalescing } from '../lruCache.ts';

export { cacheGet, cacheSet, fetchJsonWithTimeoutRetry, makeCacheKey, withCoalescing };

/** Computes great-circle Haversine distance in kilometres rounded to 0.1 km. */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return Math.round(EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

/** Logs upstream data fallback warnings outside unit-test runs. */
export function logDataWarning(prefix: string, err: unknown): void {
  if (!process.env.VITEST) {
    logger.warn(prefix, summarizeError(err));
  }
}
