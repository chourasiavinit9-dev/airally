/**
 * Low-emission habit streak and balance widget lazily composing the 35-day heatmap
 * (`StreakHeatmapVisual`) and 5-axis habit radar (`HabitRadarVisual`) with quick-log buttons.
 */
import React, { lazy, memo, Suspense, useMemo } from 'react';
import { Flame, Plus, Trophy } from 'lucide-react';
import type { HabitAxis, HabitSummary } from '../../lib/habits.ts';
import {
  useAnimatedNumber,
  WidgetFrame,
  type WidgetSizeVariant,
  type WidgetState,
} from './WidgetFrame.tsx';

const LazyStreakHeatmap = lazy(() => import('./StreakHeatmapVisual.tsx'));
const LazyHabitRadar = lazy(() => import('./HabitRadarVisual.tsx'));

/** Props accepted by `StreakBalanceWidget`. */
export interface StreakBalanceWidgetProps {
  summary: HabitSummary | null;
  status?: WidgetState;
  isStale?: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  onQuickLogHabit?: (axis: HabitAxis) => void;
  size?: WidgetSizeVariant;
  onExpand?: () => void;
  entranceDelayMs?: number;
}

const QUICK_LOG_AXES: Array<{ axis: HabitAxis; label: string }> = [
  { axis: 'ventilation', label: 'Ventilation' },
  { axis: 'mask', label: 'Mask' },
  { axis: 'cooking', label: 'Cooking' },
  { axis: 'commute', label: 'Commute' },
  { axis: 'community', label: 'Community' },
];

const StreakBalanceWidgetInner: React.FC<StreakBalanceWidgetProps> = ({
  summary,
  status = 'ready',
  isStale = false,
  errorMessage,
  onRetry,
  onQuickLogHabit,
  size = 'standard',
  onExpand,
  entranceDelayMs = 0,
}) => {
  const animatedTotal = useAnimatedNumber(summary ? summary.totalCompletedActions : null, 380);
  const animatedBest = useAnimatedNumber(summary ? summary.bestStreak : null, 380);

  const derivedStatus: WidgetState = status !== 'ready' ? status : !summary ? 'empty' : 'ready';

  const isEmptyHistory = Boolean(summary && summary.totalCompletedActions === 0);

  const dataSignature = useMemo(() => {
    if (!summary) return undefined;
    const radar = summary.radarScores
      .map((r) => `${r.axis}:${Math.round(r.score * 100)}`)
      .join(',');
    return `${summary.totalCompletedActions}|${summary.bestStreak}|${summary.currentStreak}|${radar}`;
  }, [summary]);

  return (
    <WidgetFrame
      title="Low-Emission Habit Streak & Balance"
      srTitle="Clean-air habit streak, 35-day contribution heatmap, and five-axis balance radar"
      status={derivedStatus}
      isStale={isStale}
      emptyMessage="Habit history is not available yet."
      errorMessage={errorMessage}
      onRetry={onRetry}
      size={size}
      onExpand={onExpand}
      entranceDelayMs={entranceDelayMs}
      dataSignature={dataSignature}
    >
      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center flex-1">
          {/* Left Side: Animated Total & Best Streak + Contribution Heatmap + Quick Log */}
          <div className="sm:col-span-7 flex flex-col justify-between gap-3">
            <div className="flex flex-wrap items-baseline gap-5">
              <div className="flex items-baseline gap-1.5">
                <Flame className="w-4 h-4 text-[var(--tw-good)] self-center" aria-hidden="true" />
                <span
                  data-testid="streak-total-count"
                  className="telemetry-mono text-3xl font-bold text-[var(--tw-text)]"
                >
                  {Math.round(animatedTotal ?? summary.totalCompletedActions)}
                </span>
                <span className="text-xs font-medium text-[var(--tw-muted)]">Total</span>
              </div>

              <div className="flex items-baseline gap-1.5">
                <Trophy
                  className="w-4 h-4 text-[var(--tw-moderate)] self-center"
                  aria-hidden="true"
                />
                <span
                  data-testid="streak-best-count"
                  className="telemetry-mono text-3xl font-bold text-[var(--tw-text)]"
                >
                  {Math.round(animatedBest ?? summary.bestStreak)}
                </span>
                <span className="text-xs font-medium text-[var(--tw-muted)]">Best days</span>
              </div>
            </div>

            <Suspense
              fallback={
                <div
                  className="h-28 rounded-xl telemetry-shimmer"
                  aria-label="Loading habit heatmap"
                />
              }
            >
              <LazyStreakHeatmap cells={summary.heatmap} isEmptyHistory={isEmptyHistory} />
            </Suspense>

            {/* Working Quick-Log Clean-Air Habit Bar */}
            {onQuickLogHabit && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--tw-card-border)]">
                <span className="text-[10px] font-semibold text-[var(--tw-muted)] mr-0.5">
                  Log today:
                </span>
                {QUICK_LOG_AXES.map((item) => (
                  <button
                    key={item.axis}
                    type="button"
                    data-testid={`quick-log-${item.axis}`}
                    onClick={() => onQuickLogHabit(item.axis)}
                    className="min-h-[30px] px-2 py-0.5 rounded-lg bg-[var(--tw-surface-well)] border border-[var(--tw-card-border)] hover:border-[var(--tw-good)] hover:text-[var(--tw-good)] text-[10px] font-semibold text-[var(--tw-text)] inline-flex items-center gap-1 active:scale-95 transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] cursor-pointer"
                  >
                    <Plus className="w-2.5 h-2.5" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right Side: Interactive 5-Axis Habit Balance Radar */}
          <div className="sm:col-span-5 flex flex-col items-center justify-center rounded-xl bg-[var(--tw-surface-well)] border border-[var(--tw-card-border)] p-2">
            <Suspense
              fallback={
                <div
                  className="w-40 h-40 rounded-full telemetry-shimmer"
                  aria-label="Loading habit radar"
                />
              }
            >
              <LazyHabitRadar scores={summary.radarScores} onSelectAxis={onQuickLogHabit} />
            </Suspense>
          </div>
        </div>
      )}
    </WidgetFrame>
  );
};

/** Memoized streak and habit balance widget with lazy-loaded heatmap and radar visuals. */
export const StreakBalanceWidget = memo(StreakBalanceWidgetInner);
