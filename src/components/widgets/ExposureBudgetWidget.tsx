/**
 * Daily PM2.5 exposure budget widget visualizing consumed vs. WHO 24h allowance in µg/m³·h
 * via an interactive dot matrix filterable by Outdoor, Commute, and Indoor sources.
 */
import React, { memo, useMemo, useState } from 'react';
import { HelpCircle, ShieldCheck } from 'lucide-react';
import type { ExposureBudgetBreakdown } from '../../lib/impactEngine.ts';
import {
  useAnimatedNumber,
  WidgetFrame,
  type WidgetSizeVariant,
  type WidgetState,
} from './WidgetFrame.tsx';

/** Props accepted by `ExposureBudgetWidget`. */
export interface ExposureBudgetWidgetProps {
  breakdown: ExposureBudgetBreakdown | null;
  onOpenAssumptions: () => void;
  status?: WidgetState;
  isStale?: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  size?: WidgetSizeVariant;
  onExpand?: () => void;
  entranceDelayMs?: number;
}

type SourceFilter = 'outdoor' | 'commute' | 'indoor' | null;

const ExposureBudgetWidgetInner: React.FC<ExposureBudgetWidgetProps> = ({
  breakdown,
  onOpenAssumptions,
  status = 'ready',
  isStale = false,
  errorMessage,
  onRetry,
  size = 'standard',
  onExpand,
  entranceDelayMs = 0,
}) => {
  const [selectedSource, setSelectedSource] = useState<SourceFilter>(null);
  const [inspectedSlice, setInspectedSlice] = useState<string | null>(null);

  const animatedLow = useAnimatedNumber(breakdown ? breakdown.consumedRange.low : null, 420);
  const animatedHigh = useAnimatedNumber(breakdown ? breakdown.consumedRange.high : null, 420);

  const isEmpty =
    !breakdown || (breakdown.consumedRange.high === 0 && breakdown.filledDotsCount === 0);

  const derivedStatus: WidgetState = status !== 'ready' ? status : !breakdown ? 'empty' : 'ready';

  const cols = 12;
  const dotPitch = 14;
  const rows = breakdown ? Math.ceil(breakdown.totalDots / cols) : 4;
  const svgW = cols * dotPitch;
  const svgH = rows * dotPitch;

  const toggleSource = (src: Exclude<SourceFilter, null>) => {
    setSelectedSource((prev) => (prev === src ? null : src));
  };

  const dataSignature = useMemo(() => {
    if (!breakdown) return undefined;
    return `${breakdown.consumedRange.low}-${breakdown.consumedRange.high}|${breakdown.dailyBudgetUgm3h}|${breakdown.filledDotsCount}|${breakdown.dotsBySource.outdoor}:${breakdown.dotsBySource.commute}:${breakdown.dotsBySource.indoor}`;
  }, [breakdown]);

  return (
    <WidgetFrame
      title="Daily Exposure Budget"
      srTitle="Daily PM2.5 exposure budget against WHO 24-hour guideline"
      status={derivedStatus}
      isStale={isStale}
      emptyMessage="No exposure estimate available yet."
      errorMessage={errorMessage}
      onRetry={onRetry}
      size={size}
      onExpand={onExpand}
      entranceDelayMs={entranceDelayMs}
      dataSignature={dataSignature}
    >
      {breakdown && (
        <>
          {/* Headline Range + Percent Used */}
          <div className="flex items-start justify-between gap-2 mb-2.5">
            <div>
              <div
                data-testid="exposure-budget-headline"
                className="telemetry-mono text-xl sm:text-2xl font-bold tracking-tight text-[var(--tw-text)] leading-tight"
              >
                {Math.round(animatedLow ?? breakdown.consumedRange.low)}–
                {Math.round(animatedHigh ?? breakdown.consumedRange.high)}
                <span className="text-xs font-medium text-[var(--tw-muted)] ml-1">
                  of {Math.round(breakdown.dailyBudgetUgm3h)} µg/m³-h
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-1 text-xs">
                <span
                  data-testid="exposure-budget-percent"
                  className={`telemetry-mono font-semibold ${
                    breakdown.percentUsedRange.mid > 100
                      ? 'text-[var(--tw-severe)]'
                      : breakdown.percentUsedRange.mid > 75
                        ? 'text-[var(--tw-moderate)]'
                        : 'text-[var(--tw-good)]'
                  }`}
                >
                  {breakdown.percentUsedRange.low}–{breakdown.percentUsedRange.high}% of WHO 24h
                  budget
                </span>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--tw-surface-well)] border border-[var(--tw-card-border)] text-[10px] font-medium text-[var(--tw-muted)]">
                  <ShieldCheck className="w-3 h-3 text-[var(--tw-good)]" aria-hidden="true" />
                  {breakdown.budgetVerified ? 'WHO 2021 Verified' : 'Illustrative'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenAssumptions}
              className="min-h-[44px] px-2.5 rounded-xl border border-[var(--tw-card-border)] bg-[var(--tw-surface-well)] text-[11px] font-semibold text-[var(--tw-accent)] inline-flex items-center gap-1 shrink-0 hover:border-[var(--tw-accent)] active:scale-95 transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] cursor-pointer"
            >
              <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>How calculated</span>
            </button>
          </div>

          {/* Interactive Animated Dot-Matrix SVG Grid */}
          <div className="rounded-xl bg-[var(--tw-surface-well)] border border-[var(--tw-card-border)] p-2.5 mb-2.5">
            {isEmpty ? (
              <p
                data-testid="exposure-zero-note"
                className="text-xs text-[var(--tw-muted)] text-center py-4"
              >
                0 µg/m³-hours estimated for current forecast data.
              </p>
            ) : (
              <>
                <svg
                  viewBox={`0 0 ${svgW} ${svgH}`}
                  className="w-full max-h-24 overflow-visible"
                  role="img"
                  aria-label={`Daily exposure dot matrix: ${breakdown.dotsBySource.outdoor} outdoor slices, ${breakdown.dotsBySource.commute} commute slices, ${breakdown.dotsBySource.indoor} indoor slices, ${breakdown.dotsBySource.unused} remaining budget slices out of ${breakdown.totalDots}.`}
                  onMouseLeave={() => setInspectedSlice(null)}
                >
                  {breakdown.dots.map((dot) => {
                    const col = dot.index % cols;
                    const row = Math.floor(dot.index / cols);
                    const cx = col * dotPitch + dotPitch / 2;
                    const cy = row * dotPitch + dotPitch / 2;
                    const isHighlighted = selectedSource === null || dot.source === selectedSource;
                    const isEmphasized = selectedSource !== null && dot.source === selectedSource;

                    const commonStyle: React.CSSProperties = {
                      animationDelay: `${dot.index * 11}ms`,
                      opacity: isHighlighted ? 1 : 0.2,
                      transform: isEmphasized ? 'scale(1.16)' : undefined,
                      transformBox: 'fill-box',
                      transformOrigin: 'center',
                      transition:
                        'opacity 180ms ease, transform 180ms cubic-bezier(0.16, 1, 0.3, 1)',
                    };

                    if (dot.source === 'outdoor') {
                      return (
                        <rect
                          key={dot.index}
                          data-testid="budget-dot"
                          data-source="outdoor"
                          x={cx - 4.4}
                          y={cy - 4.4}
                          width={8.8}
                          height={8.8}
                          rx={2}
                          fill="var(--tw-src-outdoor)"
                          style={commonStyle}
                          className="telemetry-dot-pop cursor-pointer"
                          onMouseEnter={() => setInspectedSlice(dot.sliceLabel)}
                          onClick={() => toggleSource('outdoor')}
                        >
                          <title>{dot.sliceLabel}</title>
                        </rect>
                      );
                    }
                    if (dot.source === 'commute') {
                      return (
                        <polygon
                          key={dot.index}
                          data-testid="budget-dot"
                          data-source="commute"
                          points={`${cx},${cy - 5} ${cx + 5},${cy} ${cx},${cy + 5} ${cx - 5},${cy}`}
                          fill="var(--tw-src-commute)"
                          style={commonStyle}
                          className="telemetry-dot-pop cursor-pointer"
                          onMouseEnter={() => setInspectedSlice(dot.sliceLabel)}
                          onClick={() => toggleSource('commute')}
                        >
                          <title>{dot.sliceLabel}</title>
                        </polygon>
                      );
                    }
                    if (dot.source === 'indoor') {
                      return (
                        <circle
                          key={dot.index}
                          data-testid="budget-dot"
                          data-source="indoor"
                          cx={cx}
                          cy={cy}
                          r={4.3}
                          fill="var(--tw-src-indoor)"
                          style={commonStyle}
                          className="telemetry-dot-pop cursor-pointer"
                          onMouseEnter={() => setInspectedSlice(dot.sliceLabel)}
                          onClick={() => toggleSource('indoor')}
                        >
                          <title>{dot.sliceLabel}</title>
                        </circle>
                      );
                    }
                    return (
                      <rect
                        key={dot.index}
                        data-testid="budget-dot"
                        data-source="unused"
                        x={cx - 3.6}
                        y={cy - 3.6}
                        width={7.2}
                        height={7.2}
                        rx={2}
                        fill="var(--tw-dot-empty)"
                        style={commonStyle}
                        className="telemetry-dot-pop"
                        onMouseEnter={() => setInspectedSlice(dot.sliceLabel)}
                      >
                        <title>{dot.sliceLabel}</title>
                      </rect>
                    );
                  })}
                </svg>

                {/* Live Dot / Source Filter Readout */}
                {(inspectedSlice || selectedSource) && (
                  <div
                    data-testid="exposure-filter-readout"
                    className="telemetry-panel-reveal mt-1.5 pt-1.5 border-t border-[var(--tw-card-border)] flex items-center justify-between gap-2 text-[10px]"
                  >
                    <span className="text-[var(--tw-text)] font-medium truncate">
                      {inspectedSlice ??
                        (selectedSource
                          ? `${selectedSource[0].toUpperCase()}${selectedSource.slice(1)}: ${breakdown.dotsBySource[selectedSource]} of ${breakdown.totalDots} WHO budget slices`
                          : null)}
                    </span>
                    {selectedSource && (
                      <button
                        type="button"
                        onClick={() => setSelectedSource(null)}
                        className="text-[var(--tw-accent)] font-semibold hover:underline shrink-0 cursor-pointer"
                      >
                        Show all
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Interactive Source Filter Cards (Outdoor | Commute | Indoor) */}
          <div className="grid grid-cols-3 gap-2 pt-0.5 text-[11px] mt-auto">
            {(
              [
                {
                  key: 'outdoor',
                  label: 'Outdoor',
                  symbol: '■',
                  colorVar: 'var(--tw-src-outdoor)',
                  testId: 'exposure-src-outdoor',
                  range: breakdown.bySource.outdoor,
                },
                {
                  key: 'commute',
                  label: 'Commute',
                  symbol: '◆',
                  colorVar: 'var(--tw-src-commute)',
                  testId: 'exposure-src-commute',
                  range: breakdown.bySource.commute,
                },
                {
                  key: 'indoor',
                  label: 'Indoor',
                  symbol: '●',
                  colorVar: 'var(--tw-src-indoor)',
                  testId: 'exposure-src-indoor',
                  range: breakdown.bySource.indoor,
                },
              ] as const
            ).map((item) => {
              const active = selectedSource === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleSource(item.key)}
                  className={`text-left rounded-lg bg-[var(--tw-surface-well)] px-2 py-1.5 border transition-all duration-150 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] cursor-pointer ${
                    active
                      ? 'border-[var(--tw-accent)] ring-1 ring-[var(--tw-accent)]/60'
                      : 'border-[var(--tw-card-border)] hover:border-[var(--tw-accent)]/60'
                  }`}
                  title={`Filter dot matrix to ${item.label} exposure`}
                >
                  <div className="flex items-center gap-1 text-[10px] text-[var(--tw-muted)]">
                    <span className="font-bold" style={{ color: item.colorVar }} aria-hidden="true">
                      {item.symbol}
                    </span>
                    <span>{item.label}</span>
                  </div>
                  <div
                    data-testid={item.testId}
                    className="telemetry-mono font-bold mt-0.5"
                    style={{ color: item.colorVar }}
                  >
                    {Math.round(item.range.low)}–{Math.round(item.range.high)}
                  </div>
                </button>
              );
            })}
          </div>

          <p className="sr-only">
            Daily exposure estimate is {Math.round(breakdown.consumedRange.low)} to{' '}
            {Math.round(breakdown.consumedRange.high)} micrograms per cubic meter hours out of the{' '}
            {Math.round(breakdown.dailyBudgetUgm3h)} WHO 24-hour guideline budget.
          </p>
        </>
      )}
    </WidgetFrame>
  );
};

/** Memoized PM2.5 exposure budget dot-matrix widget. */
export const ExposureBudgetWidget = memo(ExposureBudgetWidgetInner);
