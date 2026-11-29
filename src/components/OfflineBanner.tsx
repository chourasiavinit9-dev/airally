/**
 * Top notification banner surfacing offline network status and the timestamp of the last
 * saved LocalStorage cache snapshot.
 */
import React from 'react';
import { WifiOff } from 'lucide-react';
import { formatOfflineBannerText } from '../lib/offlineCache.ts';

interface OfflineBannerProps {
  isOnline: boolean;
  cachedSavedAtIso: string | null;
}

/** Banner informing users when network connectivity is offline and cached data is displayed. */
export const OfflineBanner: React.FC<OfflineBannerProps> = ({ isOnline, cachedSavedAtIso }) => {
  if (isOnline) return null;

  return (
    <div
      role="status"
      data-testid="offline-banner"
      className="bg-amber-600 text-white border-b border-amber-700"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
        <span className="inline-flex items-center gap-2">
          <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{formatOfflineBannerText(cachedSavedAtIso)}</span>
        </span>
        <span className="text-amber-100">
          Cached plan, hacks &amp; offline guidance active; network refresh paused.
        </span>
      </div>
    </div>
  );
};
