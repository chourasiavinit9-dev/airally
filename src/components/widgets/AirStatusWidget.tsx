/**
 * Primary Today hero widget displaying current PM2.5, AQI (CPCB or US EPA), source badge
 * (OpenAQ vs Demo), nearest station info, and pending action count.
 */
import React, { memo, useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Database,
  Radio,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import type { AqiLevel } from '../../../lib/types.ts';
import {
  CATEGORY_META,
  getStatusHeadline,
  mapLevelToTelemetryCategory,
  type MemberProfileKind,
  type TelemetryAqiCategory,
} from '../../lib/aqi.ts';
import {
  useAnimatedNumber,
  usePrefersReducedMotion,
  WidgetFrame,
  type WidgetSizeVariant,
  type WidgetState,
} from './WidgetFrame.tsx';

/** Props accepted by `AirStatusWidget`. */
export interface AirStatusWidgetProps {
  pm25: number | null;
  aqi: number | null;
  level: AqiLevel | null;
  aqiLabel?: string;
  categoryLabel?: string;
  secondaryAqiText?: string;
  updatedAtIso: string | null;
  sourceName: string;
  nearestStationLabel?: string | null;
  isDemo: boolean;
  actionsNeededCount: number;
  memberProfile?: MemberProfileKind;
  onOpenActions: () => void;
  now?: Date;
  status?: WidgetState;
  isStale?: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  isOnline?: boolean;
  size?: WidgetSizeVariant;
  onExpand?: () => void;
  entranceDelayMs?: number;
}

function formatUpdatedAgo(updatedAtIso: string | null, nowDate: Date): string {
  if (!updatedAtIso) return 'updated —';
  const parsed = Date.parse(updatedAtIso);
  if (Number.isNaN(parsed)) return 'updated —';
  const diffSec = Math.max(0, Math.floor((nowDate.getTime() - parsed) / 1000));
  if (diffSec < 60) return `updated ${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `updated ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `updated ${diffHr}h ago`;
}

function renderCategoryIcon(category: TelemetryAqiCategory) {
  switch (category) {
    case 'good':
      return <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'moderate':
    case 'poor':
      return <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'severe':
      return <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'hazardous':
      return <AlertOctagon className="w-4 h-4 shrink-0" aria-hidden="true" />;
  }
}

const AirStatusWidgetInner: React.FC<AirStatusWidgetProps> = ({
  pm25,
  aqi,
  level,
  aqiLabel = 'US AQI',
  categoryLabel,
  secondaryAqiText,
  updatedAtIso,
  sourceName,
  nearestStationLabel,
  isDemo,
  actionsNeededCount,
  memberProfile = 'adult',
  onOpenActions,
  now,
  status = 'ready',
  isStale = false,
  errorMessage,
  onRetry,
  isOnline = true,
  size = 'standard',
  onExpand,
  entranceDelayMs = 0,
}) => {
  const reducedMotion = usePrefersReducedMotion();
  const [clockNow, setClockNow] = useState<Date>(() => now ?? new Date());
  const [scanning, setScanning] = useState(false);
  const effectiveNow = now ?? clockNow;

  useEffect(() => {
    if (now || reducedMotion) return;
    const id = window.setInterval(() => setClockNow(new Date()), 15000);
    return () => window.clearInterval(id);
  }, [now, reducedMotion]);

  const animatedPm25 = useAnimatedNumber(pm25, 420);
  const animatedAqi = useAnimatedNumber(aqi, 420);

  const hasData = pm25 !== null && aqi !== null && level !== null;
  const derivedStatus: WidgetState = status !== 'ready' ? status : !hasData ? 'empty' : 'ready';

  const category: TelemetryAqiCategory = level ? mapLevelToTelemetryCategory(level) : 'moderate';
  const meta = CATEGORY_META[category];
  const showHazardStripe = derivedStatus === 'ready' && meta.isHazardStripe;
  const headline = level ? getStatusHeadline(level, memberProfile) : 'Air status unavailable';
  const safeActionsCount = Math.max(0, Math.floor(actionsNeededCount));
  const updatedText = formatUpdatedAgo(updatedAtIso, effectiveNow);
  const sourceChipText = nearestStationLabel || sourceName || 'Open-Meteo modelled';

  // Animated AQI severity gauge progress (0..500 US AQI scale)
  const aqiRatio = aqi !== null ? Math.max(0.03, Math.min(1, aqi / 500)) : 0;

  const handleQuickScan = () => {
    if (!onRetry || !isOnline || scanning) return;
    setScanning(true);
    onRetry();
    window.setTimeout(() => setScanning(false), 700);
  };

  const dataSignature = useMemo(() => {
    if (pm25 === null || aqi === null || level === null) return undefined;
    return `${Math.round(pm25)}|${Math.round(aqi)}|${aqiLabel}|${level}|${updatedAtIso ?? ''}|${sourceName}|${nearestStationLabel ?? ''}|${isDemo ? 1 : 0}|${actionsNeededCount}|${memberProfile}`;
  }, [
    pm25,
    aqi,
    aqiLabel,
    level,
    updatedAtIso,
    sourceName,
    nearestStationLabel,
    isDemo,
    actionsNeededCount,
    memberProfile,
  ]);

  return (
    <WidgetFrame
      title="Current Air Status"
      srTitle="Current air quality status, PM2.5 reading, and urgent actions"
      status={derivedStatus}
      isStale={isStale}
      emptyMessage="Waiting for local PM2.5 reading."
      errorMessage={errorMessage}
      onRetry={onRetry}
      size={size}
      onExpand={onExpand}
      hazardHeader={showHazardStripe}
      entranceDelayMs={entranceDelayMs}
      dataSignature={dataSignature}
    >
      {/* Category Badge + LIVE/DEMO Badge */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <span
          data-testid="air-status-category-badge"
          className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold border transition-colors duration-200"
          style={{
            color: meta.colorVar,
            borderColor: meta.colorVar,
            backgroundColor: 'var(--tw-surface-well)',
          }}
        >
          {renderCategoryIcon(category)}
          <span>
            {meta.symbol} {categoryLabel || meta.label}
          </span>
        </span>

        <span
          data-testid="air-status-mode-badge"
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold telemetry-mono border ${
            isDemo
              ? 'border-amber-500/50 bg-amber-500/15 text-[var(--tw-moderate)]'
              : 'border-emerald-500/45 bg-emerald-500/15 text-[var(--tw-good)]'
          }`}
        >
          {isDemo ? (
            <Database className="w-3 h-3" aria-hidden="true" />
          ) : (
            <Radio className="w-3 h-3 telemetry-pulse" aria-hidden="true" />
          )}
          <span>{isDemo ? 'DEMO' : 'LIVE'}</span>
        </span>
      </div>

      {/* Status Headline */}
      <p
        data-testid="air-status-headline"
        className="text-sm font-semibold text-[var(--tw-text)] leading-snug mb-2"
      >
        {headline}
      </p>

      {/* Big Mono PM2.5 and AQI Readouts */}
      <div className="flex items-baseline justify-between gap-3 my-1">
        <div>
          <span
            data-testid="air-status-pm25"
            className="telemetry-mono text-3xl sm:text-[34px] font-bold tracking-tight text-[var(--tw-text)]"
          >
            {animatedPm25 !== null ? Math.round(animatedPm25) : '--'}
          </span>
          <span className="telemetry-mono text-xs font-medium text-[var(--tw-muted)] ml-1">
            µg/m³ PM2.5
          </span>
        </div>

        <div className="text-right">
          <span className="block text-[10px] uppercase tracking-wider text-[var(--tw-muted)]">
            {aqiLabel}
          </span>
          <span
            data-testid="air-status-aqi"
            className="telemetry-mono text-xl font-bold transition-colors duration-200"
            style={{ color: meta.colorVar }}
          >
            {animatedAqi !== null ? Math.round(animatedAqi) : '--'}
          </span>
          {secondaryAqiText && (
            <span className="block text-[10px] telemetry-mono text-[var(--tw-muted)]">
              {secondaryAqiText}
            </span>
          )}
        </div>
      </div>

      {/* Animated AQI Severity Telemetry Meter */}
      <div
        aria-hidden="true"
        className="w-full h-1.5 rounded-full bg-[var(--tw-surface-well)] border border-[var(--tw-card-border)] overflow-hidden my-1.5"
      >
        <div
          className="h-full rounded-full origin-left transition-transform duration-500 ease-out"
          style={{
            transform: `scaleX(${aqiRatio})`,
            backgroundColor: meta.colorVar,
          }}
        />
      </div>

      {/* Updated Ago + Quick Scan Button + Source Chip */}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--tw-muted)] mt-1 mb-3">
        <span data-testid="air-status-updated" className="telemetry-mono">
          {updatedText}
        </span>

        {onRetry && (
          <button
            type="button"
            data-testid="air-status-quick-scan"
            onClick={handleQuickScan}
            disabled={!isOnline || scanning}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold transition-all duration-150 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] ${
              !isOnline
                ? 'border-[var(--tw-card-border)] bg-[var(--tw-surface-well)] text-[var(--tw-muted)] opacity-50 cursor-not-allowed'
                : 'border-[var(--tw-card-border)] bg-[var(--tw-surface-well)] text-[var(--tw-accent)] hover:border-[var(--tw-accent)] cursor-pointer'
            }`}
            title={
              !isOnline ? 'Offline: showing cached reading' : 'Refresh local air quality reading'
            }
          >
            <RefreshCw
              className={`w-2.5 h-2.5 ${scanning ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{scanning ? 'Scanning…' : 'Quick scan'}</span>
          </button>
        )}

        <span
          data-testid="air-status-source"
          className="px-2 py-0.5 rounded-md bg-[var(--tw-surface-well)] border border-[var(--tw-card-border)] text-[10px] font-medium text-[var(--tw-text)] truncate max-w-[180px]"
          title={sourceChipText}
        >
          {sourceChipText}
        </span>
      </div>

      {/* Keyboard-Operable Red-Outlined "N actions needed" CTA */}
      <div className="mt-auto">
        <button
          type="button"
          data-testid="actions-needed-btn"
          onClick={onOpenActions}
          className={`w-full min-h-[44px] px-4 rounded-2xl border-2 font-semibold text-sm inline-flex items-center justify-center gap-2 transition-all duration-200 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] cursor-pointer ${
            safeActionsCount > 0
              ? 'telemetry-cta-breathe border-[var(--tw-severe)] bg-red-500/10 text-[var(--tw-severe)] hover:bg-red-500/20'
              : 'border-[var(--tw-good)] bg-emerald-500/10 text-[var(--tw-good)] hover:bg-emerald-500/20'
          }`}
        >
          {safeActionsCount > 0 ? (
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span className="telemetry-mono">
            {safeActionsCount === 1 ? '1 action needed' : `${safeActionsCount} actions needed`}
          </span>
        </button>
      </div>
    </WidgetFrame>
  );
};

/** Memoized hero telemetry widget displaying live PM2.5 and AQI status. */
export const AirStatusWidget = memo(AirStatusWidgetInner);
