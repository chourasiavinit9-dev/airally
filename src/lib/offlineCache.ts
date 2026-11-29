/**
 * Location-keyed `localStorage` offline snapshot cache and `useOnlineStatus()` React hook
 * enabling graceful disconnected access to the latest air quality, plan, and guidance.
 */
import { useEffect, useState } from 'react';
import type { OfflineCacheBundle, OfflineGuidance } from '../../lib/types.client.ts';
import { writeStorageJson } from './browserApis.ts';
import {
  AirQualityClientSchema,
  DailyPlanClientSchema,
  isHackEntry,
  isRec,
  OfflineGuidanceClientSchema,
} from './clientSchemas.ts';

export type { OfflineCacheBundle, OfflineGuidance };

/** `localStorage` key storing the latest cached offline air/plan/guidance bundle. */
export const OFFLINE_CACHE_KEY = 'airally_offline_cache_v1';
/** `localStorage` key storing user preference for reduced-network Data Saver mode. */
export const DATA_SAVER_KEY = 'airally_data_saver_v1';

/** Builds a rounded coordinate + live/demo mode cache identifier string. */
export function buildCacheLocationKey(lat: number, lng: number, forceDemo: boolean): string {
  return `${lat.toFixed(2)},${lng.toFixed(2)}:${forceDemo ? 'demo' : 'live'}`;
}

/** Merges partial snapshot updates into `localStorage` and returns the saved bundle. */
export function writeOfflineCache(partial: Partial<OfflineCacheBundle>): OfflineCacheBundle | null {
  if (typeof window === 'undefined') return null;
  try {
    const existing = readOfflineCache();
    const next: OfflineCacheBundle = {
      airQuality:
        partial.airQuality !== undefined ? partial.airQuality : (existing?.airQuality ?? null),
      plan: partial.plan !== undefined ? partial.plan : (existing?.plan ?? null),
      hacks: partial.hacks !== undefined ? partial.hacks : (existing?.hacks ?? []),
      guidance: partial.guidance !== undefined ? partial.guidance : (existing?.guidance ?? null),
      savedAtIso: partial.savedAtIso ?? new Date().toISOString(),
      locationKey: partial.locationKey !== undefined ? partial.locationKey : existing?.locationKey,
    };
    if (!writeStorageJson(OFFLINE_CACHE_KEY, next)) return null;
    return next;
  } catch {
    return null;
  }
}

/** Reads and validates any previously cached offline bundle field-by-field from `localStorage`. */
export function readOfflineCache(): OfflineCacheBundle | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(OFFLINE_CACHE_KEY);
    if (!raw) return null;
    const rawParsed: unknown = JSON.parse(raw);
    if (!isRec(rawParsed) || typeof rawParsed.savedAtIso !== 'string') return null;
    const airParsed = AirQualityClientSchema.safeParse(rawParsed.airQuality);
    const planParsed = DailyPlanClientSchema.safeParse(rawParsed.plan);
    const guidanceParsed = OfflineGuidanceClientSchema.safeParse(rawParsed.guidance);
    return {
      airQuality: airParsed.success ? airParsed.data : null,
      plan: planParsed.success ? planParsed.data : null,
      hacks: Array.isArray(rawParsed.hacks) ? rawParsed.hacks.filter(isHackEntry) : [],
      guidance: guidanceParsed.success ? guidanceParsed.data : null,
      savedAtIso: rawParsed.savedAtIso,
      locationKey: typeof rawParsed.locationKey === 'string' ? rawParsed.locationKey : undefined,
    };
  } catch {
    return null;
  }
}

/** Formats the timestamp shown in `OfflineBanner` from a cached ISO string. */
export function formatOfflineBannerText(savedAtIso: string | null): string {
  if (!savedAtIso) {
    return 'Offline: showing cached guidance (no recent snapshot saved)';
  }
  const ts = Date.parse(savedAtIso);
  if (Number.isNaN(ts)) {
    return 'Offline: showing cached data';
  }
  const timeStr = new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `Offline: showing data from ${timeStr}`;
}

/** React hook subscribing to `navigator.onLine` online/offline browser events. */
export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);

    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  return isOnline;
}
