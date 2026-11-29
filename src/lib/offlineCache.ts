import { useEffect, useState } from 'react';
import { z } from 'zod';
import {
  OfflineCacheBundleSchema,
  OfflineGuidanceSchema,
  type OfflineCacheBundle,
  type OfflineGuidance,
} from '../../lib/types.ts';
import { writeStorageJson } from './browserApis.ts';

export type { OfflineCacheBundle, OfflineGuidance };

export const OFFLINE_CACHE_KEY = 'airally_offline_cache_v1';
export const DATA_SAVER_KEY = 'airally_data_saver_v1';

export function buildCacheLocationKey(lat: number, lng: number, forceDemo: boolean): string {
  return `${lat.toFixed(2)},${lng.toFixed(2)}:${forceDemo ? 'demo' : 'live'}`;
}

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

export function readOfflineCache(): OfflineCacheBundle | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(OFFLINE_CACHE_KEY);
    if (!raw) return null;
    const rawParsed: unknown = JSON.parse(raw);
    const full = OfflineCacheBundleSchema.safeParse(rawParsed);
    if (full.success) return full.data;
    // Graceful field-by-field fallback for older/partial localStorage snapshots
    const partial = z
      .object({
        airQuality: OfflineCacheBundleSchema.shape.airQuality.optional(),
        plan: OfflineCacheBundleSchema.shape.plan.optional(),
        hacks: OfflineCacheBundleSchema.shape.hacks.optional(),
        guidance: OfflineGuidanceSchema.nullable().optional(),
        savedAtIso: z.string(),
        locationKey: z.string().optional(),
      })
      .safeParse(rawParsed);
    if (!partial.success) return null;
    return {
      airQuality: partial.data.airQuality ?? null,
      plan: partial.data.plan ?? null,
      hacks: partial.data.hacks ?? [],
      guidance: partial.data.guidance ?? null,
      savedAtIso: partial.data.savedAtIso,
      locationKey: partial.data.locationKey,
    };
  } catch {
    return null;
  }
}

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
