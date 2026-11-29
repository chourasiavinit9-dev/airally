/**
 * Telemetry Bento Grid container orchestrating the five Today widgets (`AirStatusWidget`,
 * `AirTimelineWidget`, `ExposureBudgetWidget`, `DayPlannerWidget`, `StreakBalanceWidget`),
 * member filter syncing, expanded modal dialogs, and theme-scoped CSS variables.
 */
import React, { useMemo, useState } from 'react';
import { motion, MotionConfig } from 'motion/react';
import {
  ArrowUpDown,
  CheckCircle2,
  Circle,
  Contrast,
  LayoutGrid,
  Minimize2,
  Moon,
  RefreshCw,
  Sun,
} from 'lucide-react';
import type {
  AirQualitySnapshot,
  DailyPlanResponse,
  HouseholdProfile,
} from '../../../lib/types.ts';
import type { MemberProfileKind } from '../../lib/aqi.ts';
import { resolveAqiDisplay, type AqiStandard } from '../../utils/aqiUi.ts';
import { computeHabitSummary, type HabitAxis, type HabitLog } from '../../lib/habits.ts';
import { calculateExposureBudgetBreakdown } from '../../lib/impactEngine.ts';
import { filterZeroCostActions } from '../../lib/noCostMode.ts';
import { buildDailyPlannerBlocks, getPrioritizedActions } from '../../lib/planner.ts';
import { AirStatusWidget } from './AirStatusWidget.tsx';
import { AirTimelineWidget } from './AirTimelineWidget.tsx';
import { DayPlannerWidget } from './DayPlannerWidget.tsx';
import { ExposureBudgetWidget } from './ExposureBudgetWidget.tsx';
import { StreakBalanceWidget } from './StreakBalanceWidget.tsx';
import { ExpandedWidgetDialog, type WidgetSizeVariant, type WidgetState } from './WidgetFrame.tsx';

/** Identifier of a widget card inside the Today telemetry Bento grid. */
export type TelemetryWidgetId = 'status' | 'timeline' | 'exposure' | 'planner' | 'streak';

/** Scoped telemetry surface theme matching the app's light, dark, and AAA contrast modes. */
export type TelemetryThemeVariant = 'dark' | 'light' | 'high-contrast';

/** Props accepted by `TelemetryBentoGrid`. */
export interface TelemetryBentoGridProps {
  profile: HouseholdProfile;
  airQuality: AirQualitySnapshot | null;
  plan: DailyPlanResponse | null;
  loading: boolean;
  error: string | null;
  completedIds: string[];
  habitLog: HabitLog;
  appThemeMode: 'light' | 'high-contrast' | 'dark';
  noCostOnly?: boolean;
  dataSaver?: boolean;
  isOnline?: boolean;
  aqiStandard?: AqiStandard;
  onToggleAction: (actionId: string) => void;
  onQuickLogHabit?: (axis: HabitAxis) => void;
  onRefresh: () => void;
  onOpenAssumptions: () => void;
  now?: Date;
}

const STALE_THRESHOLD_MS = 20 * 60 * 1000;

/** Renders the responsive 5-widget Today telemetry dashboard and its action/expand controls. */
export const TelemetryBentoGrid: React.FC<TelemetryBentoGridProps> = ({
  profile,
  airQuality,
  plan,
  loading,
  error,
  completedIds,
  habitLog,
  appThemeMode,
  noCostOnly = false,
  dataSaver = false,
  isOnline = true,
  aqiStandard = 'india',
  onToggleAction,
  onQuickLogHabit,
  onRefresh,
  onOpenAssumptions,
  now,
}) => {
  const hasChild = profile.members.some((m) => m.ageGroup === 'child' || m.ageGroup === 'infant');
  const hasSenior = profile.members.some((m) => m.ageGroup === 'senior');
  const defaultMember: MemberProfileKind = hasChild ? 'child' : hasSenior ? 'senior' : 'adult';

  const [memberProfile, setMemberProfile] = useState<MemberProfileKind>(defaultMember);
  const [sizeVariant, setSizeVariant] =
    useState<Exclude<WidgetSizeVariant, 'expanded'>>('standard');
  const [bentoTheme, setBentoTheme] = useState<TelemetryThemeVariant>('dark');
  const [safetyFirstOrder, setSafetyFirstOrder] = useState(false);
  const [expandedWidget, setExpandedWidget] = useState<TelemetryWidgetId | null>(null);
  const [actionsDialogOpen, setActionsDialogOpen] = useState(false);

  // Respect global High-Contrast accessibility override automatically
  const activeTheme: TelemetryThemeVariant =
    appThemeMode === 'high-contrast' ? 'high-contrast' : bentoTheme;

  const themeClass =
    activeTheme === 'high-contrast'
      ? 'telemetry-high-contrast'
      : activeTheme === 'light'
        ? 'telemetry-light'
        : '';

  const widgetStatus: WidgetState = loading
    ? 'loading'
    : error
      ? 'error'
      : !airQuality
        ? 'empty'
        : 'ready';

  const isStale = useMemo(() => {
    if (!airQuality?.timestamp) return false;
    const refMs = (now ?? new Date()).getTime();
    const tsMs = Date.parse(airQuality.timestamp);
    return !Number.isNaN(tsMs) && refMs - tsMs > STALE_THRESHOLD_MS;
  }, [airQuality?.timestamp, now]);

  const prioritizedActions = useMemo(() => {
    const base = getPrioritizedActions(plan);
    return noCostOnly ? filterZeroCostActions(base) : base;
  }, [plan, noCostOnly]);
  const remainingActionsCount = useMemo(
    () => prioritizedActions.filter((a) => !completedIds.includes(a.id)).length,
    [prioritizedActions, completedIds],
  );

  const activeAlertsCount = useMemo(() => {
    if (!airQuality) return 0;
    const highHours = airQuality.hourly.filter((h) => h.pm25 > 55).length;
    const inversionAlert = airQuality.currentWeather.inversionRisk === 'high' ? 1 : 0;
    return highHours + inversionAlert;
  }, [airQuality]);

  const exposureBreakdown = useMemo(() => {
    if (!airQuality) return null;
    return calculateExposureBudgetBreakdown(profile, airQuality.hourly);
  }, [profile, airQuality]);

  const plannerBlocks = useMemo(
    () => buildDailyPlannerBlocks(profile, airQuality),
    [profile, airQuality],
  );

  const habitSummary = useMemo(
    () => computeHabitSummary(habitLog, now ?? new Date()),
    [habitLog, now],
  );

  const nearestStationLabel = useMemo(() => {
    if (!airQuality) return null;
    if (airQuality.source === 'measured' && airQuality.station) {
      return `OpenAQ · ${airQuality.station.name} (${airQuality.station.distanceKm.toFixed(1)} km)`;
    }
    return airQuality.sourceLabel || 'Open-Meteo modelled';
  }, [airQuality]);

  const aqiDisplay = useMemo(
    () => (airQuality ? resolveAqiDisplay(airQuality.pm25, airQuality.aqi, aqiStandard) : null),
    [airQuality, aqiStandard],
  );

  const isDemo = Boolean(airQuality?.demoMode || plan?.meta.demoMode);

  const renderWidgetById = (id: TelemetryWidgetId, size: WidgetSizeVariant) => {
    const isExpanded = size === 'expanded';
    switch (id) {
      case 'timeline':
        return (
          <AirTimelineWidget
            hourly={airQuality?.hourly ?? []}
            memberProfile={memberProfile}
            onMemberProfileChange={setMemberProfile}
            activeAlertsCount={activeAlertsCount}
            bestWindow={airQuality?.bestWindow}
            worstWindow={airQuality?.worstWindow}
            schoolRunHour={profile.schoolRunHour ?? 8}
            now={now}
            status={widgetStatus}
            isStale={isStale}
            errorMessage={error ?? undefined}
            onRetry={onRefresh}
            size={size}
            entranceDelayMs={isExpanded ? 0 : 0}
            onExpand={isExpanded ? undefined : () => setExpandedWidget('timeline')}
          />
        );
      case 'status':
        return (
          <AirStatusWidget
            pm25={airQuality ? airQuality.pm25 : null}
            aqi={aqiDisplay ? aqiDisplay.value : null}
            level={aqiDisplay ? aqiDisplay.level : null}
            aqiLabel={
              aqiDisplay ? aqiDisplay.label : aqiStandard === 'india' ? 'India AQI' : 'US AQI'
            }
            categoryLabel={aqiDisplay?.categoryLabel}
            updatedAtIso={airQuality?.timestamp ?? null}
            sourceName={airQuality?.sourceLabel ?? 'Open-Meteo modelled'}
            nearestStationLabel={nearestStationLabel}
            isDemo={isDemo}
            actionsNeededCount={remainingActionsCount}
            memberProfile={memberProfile}
            onOpenActions={() => setActionsDialogOpen(true)}
            now={now}
            status={widgetStatus}
            isStale={isStale}
            errorMessage={error ?? undefined}
            onRetry={onRefresh}
            isOnline={isOnline}
            size={size}
            entranceDelayMs={isExpanded ? 0 : 60}
            onExpand={isExpanded ? undefined : () => setExpandedWidget('status')}
          />
        );
      case 'exposure':
        return (
          <ExposureBudgetWidget
            breakdown={exposureBreakdown}
            onOpenAssumptions={onOpenAssumptions}
            status={widgetStatus}
            isStale={isStale}
            errorMessage={error ?? undefined}
            onRetry={onRefresh}
            size={size}
            entranceDelayMs={isExpanded ? 0 : 120}
            onExpand={isExpanded ? undefined : () => setExpandedWidget('exposure')}
          />
        );
      case 'planner':
        return (
          <DayPlannerWidget
            blocks={plannerBlocks}
            now={now}
            defaultView={dataSaver ? 'list' : 'timeline'}
            status={widgetStatus}
            isStale={isStale}
            errorMessage={error ?? undefined}
            onRetry={onRefresh}
            size={size}
            entranceDelayMs={isExpanded ? 0 : 180}
            onExpand={isExpanded ? undefined : () => setExpandedWidget('planner')}
          />
        );
      case 'streak':
        return (
          <StreakBalanceWidget
            summary={habitSummary}
            status={loading && habitLog.length === 0 ? 'loading' : 'ready'}
            onQuickLogHabit={onQuickLogHabit}
            size={size}
            entranceDelayMs={isExpanded ? 0 : 240}
            onExpand={isExpanded ? undefined : () => setExpandedWidget('streak')}
          />
        );
    }
  };

  const expandedTitleMap: Record<TelemetryWidgetId, string> = {
    status: 'Current Air Status',
    timeline: '24-Hour Air Timeline',
    exposure: 'Daily Exposure Budget',
    planner: 'Day Air Planner',
    streak: 'Low-Emission Habit Streak & Balance',
  };

  const orderedSlots: Array<{
    id: TelemetryWidgetId;
    colSpanClass: string;
  }> = safetyFirstOrder
    ? [
        { id: 'status', colSpanClass: 'lg:col-span-4' },
        { id: 'timeline', colSpanClass: 'lg:col-span-4' },
        { id: 'planner', colSpanClass: 'md:col-span-2 lg:col-span-4' },
        { id: 'exposure', colSpanClass: 'lg:col-span-5' },
        { id: 'streak', colSpanClass: 'md:col-span-2 lg:col-span-7' },
      ]
    : [
        { id: 'status', colSpanClass: 'order-1 lg:order-2 lg:col-span-4' },
        { id: 'timeline', colSpanClass: 'order-2 lg:order-1 lg:col-span-4' },
        { id: 'planner', colSpanClass: 'order-3 md:col-span-2 lg:order-4 lg:col-span-5' },
        { id: 'exposure', colSpanClass: 'order-4 lg:order-3 lg:col-span-4' },
        { id: 'streak', colSpanClass: 'order-5 md:col-span-2 lg:order-5 lg:col-span-7' },
      ];

  return (
    <MotionConfig reducedMotion="user">
      <div
        data-testid="telemetry-bento-root"
        className={`telemetry-surface ${themeClass} rounded-[28px] bg-[var(--tw-canvas)] border border-[var(--tw-card-border)] p-4 sm:p-5 shadow-xl transition-all duration-300 ease-out motion-reduce:transition-none`}
      >
        {/* Bento Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[var(--tw-text)]">
              Telemetry Widgets
            </h1>
            <p className="text-xs text-[var(--tw-muted)]">
              Glanceable, deterministic air telemetry for {profile.city} — not medical advice; seek
              care for breathlessness, chest pain, or severe wheeze.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Compact vs Standard Widget Size Toggle */}
            <div
              role="group"
              aria-label="Widget density"
              className="inline-flex items-center p-0.5 rounded-xl bg-[var(--tw-surface-well)] border border-[var(--tw-card-border)]"
            >
              <button
                type="button"
                aria-pressed={sizeVariant === 'compact'}
                onClick={() => setSizeVariant('compact')}
                className={`min-h-[44px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  sizeVariant === 'compact'
                    ? 'bg-[var(--tw-accent)]/20 text-[var(--tw-text)]'
                    : 'text-[var(--tw-muted)] hover:text-[var(--tw-text)]'
                }`}
              >
                <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Compact</span>
              </button>
              <button
                type="button"
                aria-pressed={sizeVariant === 'standard'}
                onClick={() => setSizeVariant('standard')}
                className={`min-h-[44px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  sizeVariant === 'standard'
                    ? 'bg-[var(--tw-accent)]/20 text-[var(--tw-text)]'
                    : 'text-[var(--tw-muted)] hover:text-[var(--tw-text)]'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Standard</span>
              </button>
            </div>

            {/* Bento Theme Variant Switcher (Dark #070B11 / Light AA / High-Contrast AAA) */}
            <div
              role="group"
              aria-label="Widget theme contrast"
              className="inline-flex items-center p-0.5 rounded-xl bg-[var(--tw-surface-well)] border border-[var(--tw-card-border)]"
            >
              {(
                [
                  { id: 'dark', label: 'Dark', icon: Moon },
                  { id: 'light', label: 'Light', icon: Sun },
                  { id: 'high-contrast', label: 'AAA', icon: Contrast },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = activeTheme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setBentoTheme(opt.id)}
                    className={`min-h-[44px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                      active
                        ? 'bg-[var(--tw-accent)]/20 text-[var(--tw-text)]'
                        : 'text-[var(--tw-muted)] hover:text-[var(--tw-text)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Smooth Grid Order Toggle (Default Bento vs Safety-First Priority) */}
            <button
              type="button"
              data-testid="bento-order-toggle"
              aria-pressed={safetyFirstOrder}
              onClick={() => setSafetyFirstOrder((prev) => !prev)}
              className={`min-h-[44px] px-2.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-all duration-300 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] cursor-pointer ${
                safetyFirstOrder
                  ? 'border-[var(--tw-accent)] bg-[var(--tw-accent)]/20 text-[var(--tw-text)]'
                  : 'border-[var(--tw-card-border)] bg-[var(--tw-surface-well)] text-[var(--tw-muted)] hover:text-[var(--tw-text)]'
              }`}
              title="Smoothly reorder widgets between default bento and safety-first priority"
            >
              <ArrowUpDown className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{safetyFirstOrder ? 'Safety order' : 'Bento order'}</span>
            </button>

            <button
              type="button"
              onClick={onRefresh}
              disabled={!isOnline}
              aria-label="Refresh telemetry readings"
              title={!isOnline ? 'Offline: showing cached snapshot' : 'Refresh telemetry readings'}
              className={`min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl border border-[var(--tw-card-border)] bg-[var(--tw-surface-well)] text-[var(--tw-text)] transition-all duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] ${
                !isOnline
                  ? 'opacity-45 cursor-not-allowed'
                  : 'hover:border-[var(--tw-accent)] cursor-pointer'
              }`}
            >
              <RefreshCw
                className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        {/*
        Responsive Bento Grid with smooth Tailwind transition-all duration-300 + FLIP layout motion:
        - Mobile (<768px): single column in strict safety-first order:
            1. AirStatus -> 2. AirTimeline -> 3. DayPlanner -> 4. ExposureBudget -> 5. StreakBalance
        - Tablet (md): 2 columns
        - Desktop (lg): 12-col bento mirroring the 3-up top / 2-up bottom reference layout
      */}
        <motion.div
          layout
          transition={{ layout: { duration: 0.3, ease: [0.16, 1, 0.3, 1] } }}
          data-testid="telemetry-bento-grid"
          className={`grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 transition-all duration-300 ease-out motion-reduce:transition-none ${
            sizeVariant === 'compact' ? 'gap-3' : 'gap-4'
          }`}
        >
          {orderedSlots.map((slot) => (
            <motion.div
              key={slot.id}
              layout
              transition={{ layout: { duration: 0.3, ease: [0.16, 1, 0.3, 1] } }}
              data-testid={`bento-slot-${slot.id}`}
              className={`${slot.colSpanClass} transition-all duration-300 ease-out motion-reduce:transition-none`}
            >
              {renderWidgetById(slot.id, sizeVariant)}
            </motion.div>
          ))}
        </motion.div>

        {/* Expanded Widget Dialog (focus trap, Esc to close, restores focus) */}
        <ExpandedWidgetDialog
          open={expandedWidget !== null}
          title={expandedWidget ? expandedTitleMap[expandedWidget] : ''}
          onClose={() => setExpandedWidget(null)}
          themeClass={themeClass}
        >
          {expandedWidget && renderWidgetById(expandedWidget, 'expanded')}
        </ExpandedWidgetDialog>

        {/* Prioritized Safety-First Actions Dialog (triggered from AirStatusWidget CTA) */}
        <ExpandedWidgetDialog
          open={actionsDialogOpen}
          title={`Safety-First Actions (${remainingActionsCount} remaining)`}
          onClose={() => setActionsDialogOpen(false)}
          themeClass={themeClass}
        >
          <p className="text-xs text-[var(--tw-muted)] mb-3">
            Ordered by immediate health protection first, with free ₹0 steps highlighted at the top.
            Checking off actions updates your habit streak live.
          </p>

          {prioritizedActions.length === 0 ? (
            <p className="text-xs text-[var(--tw-muted)] py-4">
              No pending actions for the current plan.
            </p>
          ) : (
            <ul className="space-y-2" data-testid="prioritized-actions-list">
              {prioritizedActions.map((action) => {
                const done = completedIds.includes(action.id);
                return (
                  <li key={action.id}>
                    <button
                      type="button"
                      aria-pressed={done}
                      onClick={() => onToggleAction(action.id)}
                      className={`w-full min-h-[48px] text-left rounded-2xl p-3 border flex items-start gap-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] cursor-pointer ${
                        done
                          ? 'bg-emerald-500/10 border-emerald-500/40'
                          : 'bg-[var(--tw-surface-well)] border-[var(--tw-card-border)] hover:border-[var(--tw-accent)]'
                      }`}
                    >
                      {done ? (
                        <CheckCircle2
                          className="w-5 h-5 text-[var(--tw-good)] shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                      ) : (
                        <Circle
                          className="w-5 h-5 text-[var(--tw-muted)] shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`text-sm font-semibold ${
                              done ? 'line-through text-[var(--tw-muted)]' : 'text-[var(--tw-text)]'
                            }`}
                          >
                            {action.title}
                          </span>
                          <span className="telemetry-mono text-[11px] font-semibold px-2 py-0.5 rounded-md bg-white/5 border border-[var(--tw-card-border)] text-[var(--tw-accent)]">
                            {action.cost_tier === 'free'
                              ? '₹0 Free'
                              : action.cost_tier.toUpperCase()}{' '}
                            · {action.time}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--tw-muted)] mt-1 leading-snug">
                          {action.why}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </ExpandedWidgetDialog>
      </div>
    </MotionConfig>
  );
};
