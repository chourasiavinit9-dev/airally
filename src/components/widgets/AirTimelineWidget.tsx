/**
 * Interactive 24-hour pollution timeline widget with age/risk member switching, safe-window
 * countdown, and hatched + colour-coded SVG category bands (non-colour-dependent).
 */
import React, { memo, useEffect, useId, useMemo, useState } from 'react';
import { Baby, BellRing, HeartHandshake, RotateCcw, User } from 'lucide-react';
import type { ForecastHour } from '../../../lib/types.ts';
import {
  build24hTimelineSegments,
  CATEGORY_META,
  computeSafeWindowCountdown,
  type MemberProfileKind,
  type TelemetryAqiCategory,
} from '../../lib/aqi.ts';
import {
  usePrefersReducedMotion,
  WidgetFrame,
  type WidgetSizeVariant,
  type WidgetState,
} from './WidgetFrame.tsx';

/** Props accepted by `AirTimelineWidget`. */
export interface AirTimelineWidgetProps {
  hourly: ForecastHour[];
  memberProfile: MemberProfileKind;
  onMemberProfileChange: (member: MemberProfileKind) => void;
  activeAlertsCount: number;
  bestWindow?: { startHour: number; endHour: number };
  worstWindow?: { startHour: number; endHour: number };
  schoolRunHour?: number | null;
  now?: Date;
  status?: WidgetState;
  isStale?: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  size?: WidgetSizeVariant;
  onExpand?: () => void;
  entranceDelayMs?: number;
}

const MEMBER_OPTIONS: Array<{
  id: MemberProfileKind;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'child', label: 'Child', icon: Baby },
  { id: 'senior', label: 'Senior', icon: HeartHandshake },
  { id: 'adult', label: 'Adult', icon: User },
];

const EVENT_LABELS: Record<'school_run' | 'cooking' | 'peak_traffic', string> = {
  school_run: 'School run',
  cooking: 'Cooking peak',
  peak_traffic: 'Peak traffic',
};

function getPatternFillUrl(uid: string, category: TelemetryAqiCategory): string {
  return `url(#${uid}-pat-${category})`;
}

const AirTimelineWidgetInner: React.FC<AirTimelineWidgetProps> = ({
  hourly,
  memberProfile,
  onMemberProfileChange,
  activeAlertsCount,
  bestWindow,
  worstWindow,
  schoolRunHour = 8,
  now,
  status = 'ready',
  isStale = false,
  errorMessage,
  onRetry,
  size = 'standard',
  onExpand,
  entranceDelayMs = 0,
}) => {
  const uid = useId().replace(/:/g, '');
  const reducedMotion = usePrefersReducedMotion();
  const [tickNow, setTickNow] = useState<Date>(() => now ?? new Date());
  const [liveAnnouncement, setLiveAnnouncement] = useState<string>('');
  const [selectedHour, setSelectedHour] = useState<number | null>(null);
  const [hoveredHour, setHoveredHour] = useState<number | null>(null);
  const [alertsDrawerOpen, setAlertsDrawerOpen] = useState(false);

  // Keep external `now` prop deterministic when supplied (e.g., tests or snapshots)
  const effectiveNow = now ?? tickNow;

  useEffect(() => {
    if (now || reducedMotion) return;
    const id = window.setInterval(() => {
      setTickNow(new Date());
    }, 1000);
    return () => window.clearInterval(id);
  }, [now, reducedMotion]);

  const segments = useMemo(
    () => build24hTimelineSegments(hourly, memberProfile, schoolRunHour),
    [hourly, memberProfile, schoolRunHour],
  );

  const countdown = useMemo(
    () =>
      computeSafeWindowCountdown({
        segments,
        nowDate: effectiveNow,
        member: memberProfile,
        bestWindow,
        worstWindow,
      }),
    [segments, effectiveNow, memberProfile, bestWindow, worstWindow],
  );

  // Throttle aria-live announcements to once per minute or on mode/member switch
  const currentMinuteBucket = `${countdown.mode}-${memberProfile}-${Math.floor(
    countdown.secondsRemaining / 60,
  )}`;
  useEffect(() => {
    setLiveAnnouncement(
      `${countdown.label}. Best window ${countdown.bestWindowText}; worst ${countdown.worstWindowText}.`,
    );
  }, [currentMinuteBucket, countdown.label, countdown.bestWindowText, countdown.worstWindowText]);

  const derivedStatus: WidgetState =
    status !== 'ready' ? status : hourly.length === 0 ? 'empty' : 'ready';

  const nowFraction = (effectiveNow.getHours() * 60 + effectiveNow.getMinutes()) / (24 * 60);
  const nowMarkerPercent = Math.max(0, Math.min(100, nowFraction * 100));

  const safeAlerts = Math.max(0, Math.floor(activeAlertsCount));
  const activeInspectHour = hoveredHour ?? selectedHour;
  const inspectedSegment =
    activeInspectHour !== null
      ? (segments.find((s) => s.hour === activeInspectHour) ?? null)
      : null;

  const peakAlertHours = useMemo(
    () =>
      segments
        .filter(
          (s) => s.category === 'severe' || s.category === 'hazardous' || s.category === 'poor',
        )
        .sort((a, b) => b.pm25 - a.pm25)
        .slice(0, 4),
    [segments],
  );

  const dataSignature = useMemo(() => {
    if (hourly.length === 0) return undefined;
    const series = hourly.map((h) => `${h.hour}:${Math.round(h.pm25)}`).join(',');
    return `${memberProfile}|${activeAlertsCount}|${schoolRunHour ?? ''}|${bestWindow?.startHour ?? ''}-${bestWindow?.endHour ?? ''}|${worstWindow?.startHour ?? ''}-${worstWindow?.endHour ?? ''}|${series}`;
  }, [hourly, memberProfile, activeAlertsCount, schoolRunHour, bestWindow, worstWindow]);

  return (
    <WidgetFrame
      title="24-Hour Air Timeline"
      srTitle="24-hour air quality timeline and safe window countdown"
      status={derivedStatus}
      isStale={isStale}
      emptyMessage="Hourly forecast is not loaded yet."
      errorMessage={errorMessage}
      onRetry={onRetry}
      size={size}
      onExpand={onExpand}
      entranceDelayMs={entranceDelayMs}
      dataSignature={dataSignature}
    >
      {/* Header: Member Profile Pill Toggle + Interactive Active Alerts Badge */}
      <div className="flex items-center justify-between gap-2 mb-3">
        <div
          role="group"
          aria-label="Household member sensitivity"
          className="inline-flex items-center p-0.5 rounded-full bg-[var(--tw-surface-well)] border border-[var(--tw-card-border)]"
        >
          {MEMBER_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = memberProfile === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => onMemberProfileChange(opt.id)}
                className={`min-h-[44px] px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] transition-all duration-150 active:scale-95 cursor-pointer ${
                  active
                    ? 'bg-[var(--tw-accent)]/20 text-[var(--tw-text)] border border-[var(--tw-accent)]/60 shadow-sm'
                    : 'text-[var(--tw-muted)] hover:text-[var(--tw-text)] border border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          data-testid="active-alerts-badge"
          aria-expanded={alertsDrawerOpen}
          onClick={() => setAlertsDrawerOpen((prev) => !prev)}
          className={`min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold telemetry-mono border transition-all duration-150 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] cursor-pointer ${
            safeAlerts > 0
              ? 'bg-amber-500/20 text-[var(--tw-moderate)] border-amber-500/45 hover:bg-amber-500/30'
              : 'bg-emerald-500/15 text-[var(--tw-good)] border-emerald-500/40 hover:bg-emerald-500/25'
          }`}
          aria-label={`${safeAlerts} active air alerts — toggle details`}
          title="Click to inspect peak alert hours"
        >
          <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{safeAlerts}</span>
        </button>
      </div>

      {/* Expandable Active Alerts Summary */}
      {alertsDrawerOpen && (
        <div
          data-testid="timeline-alerts-drawer"
          className="telemetry-panel-reveal mb-2.5 rounded-xl bg-[var(--tw-surface-well)] border border-[var(--tw-card-border)] p-2.5 text-[11px]"
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="font-semibold text-[var(--tw-text)]">
              Peak Smog Hours ({memberProfile})
            </span>
            <span className="telemetry-mono text-[10px] text-[var(--tw-muted)]">
              {safeAlerts} total alerts
            </span>
          </div>
          {peakAlertHours.length === 0 ? (
            <p className="text-[var(--tw-good)]">No severe pollution spikes detected today.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {peakAlertHours.map((seg) => (
                <button
                  key={seg.hour}
                  type="button"
                  onClick={() => {
                    setSelectedHour(seg.hour);
                    setAlertsDrawerOpen(false);
                  }}
                  className="telemetry-mono text-[10px] font-semibold px-2 py-1 rounded-lg bg-white/5 border border-[var(--tw-card-border)] hover:border-[var(--tw-accent)] text-[var(--tw-text)] cursor-pointer transition-colors"
                >
                  {String(seg.hour).padStart(2, '0')}:00 · {Math.round(seg.pm25)} µg/m³
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Big Mono Countdown */}
      <div className="mb-1.5">
        <p
          data-testid="timeline-mode-label"
          className="text-[11px] font-medium text-[var(--tw-muted)]"
        >
          {countdown.mode === 'safe_now'
            ? 'Safe now, ends in'
            : countdown.mode === 'upcoming'
              ? 'Next safe window in'
              : 'No safe window today'}
        </p>
        <div
          data-testid="timeline-countdown"
          className="telemetry-mono text-3xl sm:text-[34px] font-semibold tracking-tight leading-none text-[var(--tw-text)] mt-0.5 transition-opacity duration-200"
        >
          {countdown.formattedHms}
        </div>
        <span className="sr-only" aria-live="polite" aria-atomic="true">
          {liveAnnouncement}
        </span>
      </div>

      {/* Segment Summary ("57m · 24m · 26m") for Good / Caution / Poor */}
      <div
        data-testid="timeline-block-summary"
        className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs telemetry-mono font-semibold mb-3"
      >
        <span className="inline-flex items-center gap-1 text-[var(--tw-good)]">
          <span aria-hidden="true">✓</span>
          <span>{countdown.nextBlockSummary.goodMinutes}m</span>
          <span className="font-sans text-[10px] font-medium text-[var(--tw-muted)]">good</span>
        </span>
        <span aria-hidden="true" className="text-[var(--tw-muted)]">
          ·
        </span>
        <span className="inline-flex items-center gap-1 text-[var(--tw-moderate)]">
          <span aria-hidden="true">◆</span>
          <span>{countdown.nextBlockSummary.cautionMinutes}m</span>
          <span className="font-sans text-[10px] font-medium text-[var(--tw-muted)]">caution</span>
        </span>
        <span aria-hidden="true" className="text-[var(--tw-muted)]">
          ·
        </span>
        <span className="inline-flex items-center gap-1 text-[var(--tw-poor)]">
          <span aria-hidden="true">▲</span>
          <span>{countdown.nextBlockSummary.poorMinutes}m</span>
          <span className="font-sans text-[10px] font-medium text-[var(--tw-muted)]">poor</span>
        </span>
      </div>

      {/* 24h Interactive Animated Segmented SVG Bar */}
      <div className="relative rounded-xl bg-[var(--tw-surface-well)] p-2 border border-[var(--tw-card-border)]">
        <svg
          viewBox="0 0 240 48"
          className="w-full h-14 overflow-visible"
          role="img"
          aria-label={`24-hour forecast bar for ${memberProfile}. Best window ${countdown.bestWindowText}; worst ${countdown.worstWindowText}.`}
          onMouseLeave={() => setHoveredHour(null)}
        >
          <defs>
            {/* Good: solid */}
            <pattern id={`${uid}-pat-good`} width="6" height="6" patternUnits="userSpaceOnUse">
              <rect width="6" height="6" fill="var(--tw-good)" />
            </pattern>
            {/* Moderate: dotted */}
            <pattern id={`${uid}-pat-moderate`} width="6" height="6" patternUnits="userSpaceOnUse">
              <rect width="6" height="6" fill="var(--tw-moderate)" fillOpacity="0.82" />
              <circle cx="3" cy="3" r="1.2" fill="#070B11" fillOpacity="0.45" />
            </pattern>
            {/* Poor: diagonal stripes */}
            <pattern
              id={`${uid}-pat-poor`}
              width="6"
              height="6"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect width="6" height="6" fill="var(--tw-poor)" fillOpacity="0.88" />
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="6"
                stroke="#070B11"
                strokeWidth="1.8"
                strokeOpacity="0.45"
              />
            </pattern>
            {/* Severe: crosshatch */}
            <pattern id={`${uid}-pat-severe`} width="6" height="6" patternUnits="userSpaceOnUse">
              <rect width="6" height="6" fill="var(--tw-severe)" fillOpacity="0.9" />
              <path d="M0 0L6 6M6 0L0 6" stroke="#070B11" strokeWidth="1.2" strokeOpacity="0.5" />
            </pattern>
            {/* Hazardous: vertical bars */}
            <pattern id={`${uid}-pat-hazardous`} width="5" height="6" patternUnits="userSpaceOnUse">
              <rect width="5" height="6" fill="var(--tw-hazardous)" />
              <line
                x1="2.5"
                y1="0"
                x2="2.5"
                y2="6"
                stroke="#ffffff"
                strokeWidth="1"
                strokeOpacity="0.35"
              />
            </pattern>
          </defs>

          {segments.map((seg) => {
            const x = seg.hour * 10;
            const meta = CATEGORY_META[seg.category];
            const isActive = activeInspectHour === seg.hour;
            const isDimmed = activeInspectHour !== null && !isActive;

            return (
              <g
                key={seg.hour}
                data-testid={`timeline-seg-${seg.hour}`}
                data-category={seg.category}
                className="cursor-pointer"
                tabIndex={0}
                role="button"
                aria-label={`${String(seg.hour).padStart(2, '0')}:00 ${meta.label}, ${Math.round(seg.pm25)} micrograms per cubic meter`}
                onMouseEnter={() => setHoveredHour(seg.hour)}
                onFocus={() => setHoveredHour(seg.hour)}
                onBlur={() => setHoveredHour(null)}
                onClick={() => setSelectedHour((prev) => (prev === seg.hour ? null : seg.hour))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedHour((prev) => (prev === seg.hour ? null : seg.hour));
                  }
                }}
              >
                <rect
                  x={x + 0.6}
                  y={isActive ? 2 : 4}
                  width={8.8}
                  height={isActive ? 32 : 30}
                  rx={2}
                  fill={getPatternFillUrl(uid, seg.category)}
                  stroke={isActive ? '#FFFFFF' : 'none'}
                  strokeWidth={isActive ? 1.2 : 0}
                  style={{
                    animationDelay: `${seg.hour * 16}ms`,
                    opacity: isDimmed ? 0.45 : 1,
                    transition: 'opacity 160ms ease, y 160ms ease, height 160ms ease',
                  }}
                  className="telemetry-bar-grow"
                >
                  <title>{`${String(seg.hour).padStart(2, '0')}:00 — ${meta.label} (${seg.pm25} µg/m³)`}</title>
                </rect>

                {/* Event dots underneath the bar */}
                {seg.eventTag === 'school_run' && (
                  <circle
                    cx={x + 5}
                    cy={41}
                    r={isActive ? 2.8 : 2.2}
                    fill="var(--tw-accent)"
                    data-testid={`event-dot-${seg.hour}`}
                  >
                    <title>{`${String(seg.hour).padStart(2, '0')}:00 School run`}</title>
                  </circle>
                )}
                {seg.eventTag === 'cooking' && (
                  <rect
                    x={x + 3.2}
                    y={39.2}
                    width={3.6}
                    height={3.6}
                    rx={0.6}
                    fill="var(--tw-moderate)"
                    data-testid={`event-dot-${seg.hour}`}
                  >
                    <title>{`${String(seg.hour).padStart(2, '0')}:00 Cooking peak`}</title>
                  </rect>
                )}
                {seg.eventTag === 'peak_traffic' && (
                  <polygon
                    points={`${x + 5},38.5 ${x + 7.2},43 ${x + 2.8},43`}
                    fill="var(--tw-severe)"
                    data-testid={`event-dot-${seg.hour}`}
                  >
                    <title>{`${String(seg.hour).padStart(2, '0')}:00 Peak traffic`}</title>
                  </polygon>
                )}
              </g>
            );
          })}

          {/* Thin crisp white animated "now" marker */}
          <g
            data-testid="timeline-now-marker"
            data-now-percent={nowMarkerPercent.toFixed(1)}
            className="telemetry-playhead-glow pointer-events-none"
          >
            <line
              x1={(nowMarkerPercent / 100) * 240}
              y1={0}
              x2={(nowMarkerPercent / 100) * 240}
              y2={37}
              stroke="#FFFFFF"
              strokeWidth={1.8}
            />
            <circle cx={(nowMarkerPercent / 100) * 240} cy={2} r={2.4} fill="#FFFFFF" />
          </g>
        </svg>

        {/* Interactive Inspected Hour Strip OR Default Legend Row */}
        {inspectedSegment ? (
          <div
            key={inspectedSegment.hour}
            data-testid="timeline-hour-inspector"
            className="telemetry-panel-reveal flex flex-wrap items-center justify-between gap-2 mt-1.5 pt-1.5 border-t border-[var(--tw-card-border)] text-[11px]"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="telemetry-mono font-bold text-[var(--tw-text)]">
                {String(inspectedSegment.hour).padStart(2, '0')}:00
              </span>
              <span
                className="font-semibold"
                style={{ color: CATEGORY_META[inspectedSegment.category].colorVar }}
              >
                {CATEGORY_META[inspectedSegment.category].symbol}{' '}
                {CATEGORY_META[inspectedSegment.category].label}
              </span>
              <span className="telemetry-mono text-[var(--tw-muted)]">
                {Math.round(inspectedSegment.pm25)} µg/m³
              </span>
              {inspectedSegment.eventTag && (
                <span className="text-[10px] text-[var(--tw-accent)] font-semibold">
                  · {EVENT_LABELS[inspectedSegment.eventTag]}
                </span>
              )}
            </div>
            {selectedHour !== null && (
              <button
                type="button"
                onClick={() => setSelectedHour(null)}
                className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--tw-accent)] hover:underline cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                Reset
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 mt-1 text-[10px] text-[var(--tw-muted)]">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span
                  className="inline-block w-2 h-2 rounded-full bg-[var(--tw-accent)]"
                  aria-hidden="true"
                />
                School
              </span>
              <span className="inline-flex items-center gap-1">
                <span
                  className="inline-block w-2 h-2 rounded-[2px] bg-[var(--tw-moderate)]"
                  aria-hidden="true"
                />
                Cooking
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="text-[var(--tw-severe)] leading-none" aria-hidden="true">
                  ▲
                </span>
                Traffic
              </span>
            </div>
            <span className="telemetry-mono">Tap any hour · 00h–24h</span>
          </div>
        )}
      </div>

      {/* Accessible Text Summary */}
      <p
        data-testid="timeline-text-summary"
        className="mt-2.5 text-[11px] leading-snug text-[var(--tw-muted)]"
      >
        Best window{' '}
        <strong className="telemetry-mono text-[var(--tw-text)]">{countdown.bestWindowText}</strong>
        ; worst{' '}
        <strong className="telemetry-mono text-[var(--tw-text)]">
          {countdown.worstWindowText}
        </strong>
        .
      </p>
    </WidgetFrame>
  );
};

/** Memoized 24-hour clean-air window timeline widget. */
export const AirTimelineWidget = memo(AirTimelineWidgetInner);
