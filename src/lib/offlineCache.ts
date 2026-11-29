import { useEffect, useState } from 'react';
import type { AirQualitySnapshot, DailyPlanResponse, HackEntry } from '../../lib/types.ts';

export interface OfflineGuidance {
  version: string;
  disclaimer: string;
  quickFiveMinuteActions: Array<{
    id: string;
    title: string;
    effortMinutes: number;
    estimatedImpactScore: number;
    cost_tier: 'free';
    why: string;
  }>;
  emergencySigns: string[];
  offlineNotice: string;
  entries?: Array<{
    id: string;
    title: string;
    summary: string;
    topic: string;
    source: string;
    url: string;
    verified: boolean;
  }>;
}

export interface OfflineCacheBundle {
  airQuality: AirQualitySnapshot | null;
  plan: DailyPlanResponse | null;
  hacks: HackEntry[];
  guidance: OfflineGuidance | null;
  savedAtIso: string;
  locationKey?: string;
}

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
    localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(next));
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
    const parsed = JSON.parse(raw) as Partial<OfflineCacheBundle>;
    if (!parsed || typeof parsed.savedAtIso !== 'string') return null;
    return {
      airQuality: parsed.airQuality ?? null,
      plan: parsed.plan ?? null,
      hacks: Array.isArray(parsed.hacks) ? parsed.hacks : [],
      guidance: parsed.guidance ?? null,
      savedAtIso: parsed.savedAtIso,
      locationKey: typeof parsed.locationKey === 'string' ? parsed.locationKey : undefined,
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
