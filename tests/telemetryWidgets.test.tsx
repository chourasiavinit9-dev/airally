// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { ForecastHour, HouseholdProfile } from '../lib/types.ts';
import { build24hTimelineSegments, computeSafeWindowCountdown } from '../src/lib/aqi.ts';
import { computeHabitSummary, type HabitLog } from '../src/lib/habits.ts';
import { calculateExposureBudgetBreakdown } from '../src/lib/impactEngine.ts';
import {
  buildDailyPlannerBlocks,
  getPlayheadPercent,
  resolveNonOverlappingBlocks,
} from '../src/lib/planner.ts';
import { AirStatusWidget } from '../src/components/widgets/AirStatusWidget.tsx';
import { AirTimelineWidget } from '../src/components/widgets/AirTimelineWidget.tsx';
import { DayPlannerWidget } from '../src/components/widgets/DayPlannerWidget.tsx';
import { ExposureBudgetWidget } from '../src/components/widgets/ExposureBudgetWidget.tsx';
import { StreakBalanceWidget } from '../src/components/widgets/StreakBalanceWidget.tsx';
import { TelemetryBentoGrid } from '../src/components/widgets/TelemetryBentoGrid.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SAMPLE_PROFILE: HouseholdProfile = {
  city: 'Asansol',
  pincode: '713301',
  lat: 23.6739,
  lng: 86.9524,
  members: [
    { id: 'm1', label: 'Parent', ageGroup: 'adult', conditions: ['none'] },
    { id: 'm2', label: 'Child', ageGroup: 'child', conditions: ['none'] },
  ],
  homeType: 'apartment',
  windows: 'leaky',
  cookingFuel: 'lpg',
  usesIncenseOrCoil: true,
  commuteMode: 'two_wheeler',
  outdoorWork: false,
  budgetTier: '500',
  hasPurifier: false,
  language: 'en',
  schoolRunHour: 8,
};

function makeHourly(pmByHour: (h: number) => number): ForecastHour[] {
  return Array.from({ length: 24 }, (_, hour) => {
    const pm25 = pmByHour(hour);
    return {
      time: `2026-11-27T${String(hour).padStart(2, '0')}:00`,
      hour,
      pm25,
      pm10: Math.round(pm25 * 1.4),
      aqi: Math.min(500, Math.round(pm25 * 1.6)),
      tempC: 16,
      humidity: 60,
      windKmh: 6,
      windDirDeg: 290,
      precipMm: 0,
      boundaryLayerM: 350,
      inversionRisk: pm25 > 120 ? 'high' : pm25 > 55 ? 'moderate' : 'low',
    };
  });
}

describe('Telemetry Widgets — AirTimelineWidget', () => {
  it('sums 24 hourly segments to 24h, positions now marker, and shows upcoming safe countdown', () => {
    const hourly = makeHourly((h) => (h >= 13 && h <= 15 ? 24 : 185));
    const segments = build24hTimelineSegments(hourly, 'adult', 8);
    expect(segments).toHaveLength(24);
    expect(segments.reduce((acc, s) => acc + s.durationMinutes, 0)).toBe(1440);

    const fixedNow = new Date(2026, 10, 27, 10, 30, 0);
    render(
      <AirTimelineWidget
        hourly={hourly}
        memberProfile="adult"
        onMemberProfileChange={vi.fn()}
        activeAlertsCount={18}
        bestWindow={{ startHour: 13, endHour: 15 }}
        worstWindow={{ startHour: 7, endHour: 9 }}
        now={fixedNow}
      />,
    );

    expect(
      screen.getByRole('region', { name: /24-hour air quality timeline/i }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('timeline-countdown')).toHaveTextContent('02:30:00');
    expect(screen.getByTestId('timeline-mode-label')).toHaveTextContent(/Next safe window in/i);
    expect(screen.getByTestId('timeline-now-marker')).toHaveAttribute('data-now-percent', '43.8');
    expect(screen.getByTestId('timeline-text-summary')).toHaveTextContent(
      /Best window 13:00 to 15:00; worst 07:00 to 09:00/i,
    );
  });

  it('handles edge cases: safe now and no safe window today', () => {
    const safeHourly = makeHourly((h) => (h >= 10 && h <= 13 ? 18 : 140));
    const nowAt11 = new Date(2026, 10, 27, 11, 0, 0);
    const safeCountdown = computeSafeWindowCountdown({
      segments: build24hTimelineSegments(safeHourly, 'adult'),
      nowDate: nowAt11,
      member: 'adult',
    });
    expect(safeCountdown.mode).toBe('safe_now');
    expect(safeCountdown.formattedHms).toBe('03:00:00');

    const severeAllDay = makeHourly(() => 240);
    render(
      <AirTimelineWidget
        hourly={severeAllDay}
        memberProfile="child"
        onMemberProfileChange={vi.fn()}
        activeAlertsCount={24}
        now={nowAt11}
      />,
    );
    expect(screen.getByTestId('timeline-mode-label')).toHaveTextContent(/No safe window today/i);
    expect(screen.getByTestId('timeline-countdown')).toHaveTextContent('--:--:--');
  });

  it('respects prefers-reduced-motion by disabling live countdown interval ticks', () => {
    const setIntervalSpy = vi.spyOn(window, 'setInterval');
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)',
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });

    const hourly = makeHourly((h) => (h === 14 ? 22 : 160));
    render(
      <AirTimelineWidget
        hourly={hourly}
        memberProfile="adult"
        onMemberProfileChange={vi.fn()}
        activeAlertsCount={12}
      />,
    );
    expect(setIntervalSpy).not.toHaveBeenCalled();
  });
});

describe('Telemetry Widgets — AirStatusWidget', () => {
  it('shows hazard stripe header ONLY for severe/hazardous levels and renders stale/demo badges + action count', () => {
    const onOpen = vi.fn();
    const now = new Date('2026-11-27T12:00:00Z');

    const { rerender } = render(
      <AirStatusWidget
        pm25={260}
        aqi={311}
        level="hazardous"
        updatedAtIso="2026-11-27T11:25:00Z"
        sourceName="Open-Meteo modelled"
        isDemo={true}
        isStale={true}
        actionsNeededCount={4}
        onOpenActions={onOpen}
        now={now}
      />,
    );

    expect(screen.getByRole('region', { name: /Current air quality status/i })).toBeInTheDocument();
    expect(screen.getByTestId('hazard-stripe-header')).toBeInTheDocument();
    expect(screen.getByTestId('air-status-mode-badge')).toHaveTextContent('DEMO');
    expect(screen.getByTestId('stale-badge')).toHaveTextContent(/Stale data/i);

    const cta = screen.getByTestId('actions-needed-btn');
    expect(cta).toHaveTextContent('4 actions needed');
    fireEvent.click(cta);
    expect(onOpen).toHaveBeenCalledTimes(1);

    // Re-render at moderate level — hazard stripe must NOT render
    rerender(
      <AirStatusWidget
        pm25={28}
        aqi={84}
        level="moderate"
        updatedAtIso="2026-11-27T11:59:30Z"
        sourceName="Open-Meteo modelled"
        isDemo={false}
        isStale={false}
        actionsNeededCount={0}
        onOpenActions={onOpen}
        now={now}
      />,
    );
    expect(screen.queryByTestId('hazard-stripe-header')).not.toBeInTheDocument();
    expect(screen.getByTestId('air-status-mode-badge')).toHaveTextContent('LIVE');
    expect(screen.getByTestId('air-status-updated')).toHaveTextContent('updated 30s ago');
  });
});

describe('Telemetry Widgets — ExposureBudgetWidget', () => {
  it('matches impactEngine dot fill math, shows range (never single number), and handles zero data', () => {
    const hourly = makeHourly(() => 45);
    const breakdown = calculateExposureBudgetBreakdown(SAMPLE_PROFILE, hourly, undefined, 48);

    expect(breakdown.dailyBudgetUgm3h).toBe(360);
    expect(breakdown.budgetVerified).toBe(true);
    expect(
      breakdown.dotsBySource.outdoor +
        breakdown.dotsBySource.commute +
        breakdown.dotsBySource.indoor +
        breakdown.dotsBySource.unused,
    ).toBe(48);
    expect(breakdown.dots).toHaveLength(48);

    const onAssumptions = vi.fn();
    const { rerender } = render(
      <ExposureBudgetWidget breakdown={breakdown} onOpenAssumptions={onAssumptions} />,
    );

    expect(
      screen.getByRole('region', { name: /Daily PM2\.5 exposure budget/i }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('exposure-budget-headline')).toHaveTextContent(/–.*of 360 µg\/m³-h/i);
    expect(screen.getAllByTestId('budget-dot')).toHaveLength(48);

    fireEvent.click(screen.getByRole('button', { name: /How calculated/i }));
    expect(onAssumptions).toHaveBeenCalledTimes(1);

    // Zero data test
    const zeroBreakdown = calculateExposureBudgetBreakdown(SAMPLE_PROFILE, [], undefined, 48);
    rerender(<ExposureBudgetWidget breakdown={zeroBreakdown} onOpenAssumptions={onAssumptions} />);
    expect(screen.getByTestId('exposure-zero-note')).toHaveTextContent(/0 µg\/m³-hours/i);
  });
});

describe('Telemetry Widgets — DayPlannerWidget', () => {
  it('enforces non-overlapping blocks, sets playhead position, and toggles accessible list view', () => {
    const blocks = buildDailyPlannerBlocks(SAMPLE_PROFILE, null);
    const resolved = resolveNonOverlappingBlocks(blocks);
    for (let i = 1; i < resolved.length; i++) {
      expect(resolved[i].startMinute).toBeGreaterThanOrEqual(resolved[i - 1].endMinute);
    }

    const fixedNow = new Date(2026, 10, 27, 15, 0, 0);
    expect(getPlayheadPercent(fixedNow)).toBe(62.5);

    render(<DayPlannerWidget blocks={resolved} now={fixedNow} />);
    expect(screen.getByRole('region', { name: /Day planner/i })).toBeInTheDocument();
    expect(screen.getByTestId('planner-now-playhead')).toHaveAttribute(
      'data-playhead-percent',
      '62.5',
    );

    // Toggle to accessible list view fallback
    fireEvent.click(screen.getByTestId('planner-view-toggle'));
    expect(screen.getByTestId('planner-list-view')).toBeInTheDocument();
    expect(screen.getAllByText(/Why this time:/i).length).toBeGreaterThan(0);
  });
});

describe('Telemetry Widgets — StreakBalanceWidget', () => {
  it('bounds radar scores strictly to [0, 1] and handles empty history heatmap cleanly', async () => {
    const denseLog: HabitLog = Array.from({ length: 10 }, (_, idx) => ({
      date: `2026-11-${String(18 + idx).padStart(2, '0')}`,
      completedCount: 18,
      axes: { commute: 5, cooking: 5, ventilation: 5, mask: 5, community: 5 },
    }));

    const summary = computeHabitSummary(denseLog, new Date(2026, 10, 27));
    expect(summary.bestStreak).toBe(10);
    for (const axis of summary.radarScores) {
      expect(axis.score).toBeGreaterThanOrEqual(0);
      expect(axis.score).toBeLessThanOrEqual(1);
    }

    // Empty history render
    const emptySummary = computeHabitSummary([], new Date(2026, 10, 27));
    render(<StreakBalanceWidget summary={emptySummary} />);

    expect(screen.getByRole('region', { name: /Clean-air habit streak/i })).toBeInTheDocument();
    expect(screen.getByTestId('streak-total-count')).toHaveTextContent('0');
    expect(screen.getByTestId('streak-best-count')).toHaveTextContent('0');

    await waitFor(() => {
      expect(screen.getAllByTestId('heatmap-cell')).toHaveLength(35);
      expect(screen.getByTestId('heatmap-empty-note')).toBeInTheDocument();
      expect(screen.getByTestId('habit-radar-table')).toBeInTheDocument();
    });
  });

  it('supports interactive controls across all 5 animated widgets', async () => {
    const hourly = makeHourly((h) => (h === 14 ? 22 : 195));
    const fixedNow = new Date(2026, 10, 27, 10, 0, 0);

    // 1. AirTimelineWidget: clicking an hour segment & alerts badge
    render(
      <AirTimelineWidget
        hourly={hourly}
        memberProfile="adult"
        onMemberProfileChange={vi.fn()}
        activeAlertsCount={14}
        now={fixedNow}
      />,
    );
    fireEvent.click(screen.getByTestId('timeline-seg-14'));
    expect(screen.getByTestId('timeline-hour-inspector')).toHaveTextContent('14:00');
    fireEvent.click(screen.getByTestId('active-alerts-badge'));
    expect(screen.getByTestId('timeline-alerts-drawer')).toBeInTheDocument();
    cleanup();

    // 2. AirStatusWidget: Quick scan button triggers refresh callback
    const onRetry = vi.fn();
    render(
      <AirStatusWidget
        pm25={180}
        aqi={230}
        level="very_unhealthy"
        updatedAtIso="2026-11-27T09:58:00Z"
        sourceName="Open-Meteo modelled"
        isDemo={false}
        actionsNeededCount={3}
        onOpenActions={vi.fn()}
        onRetry={onRetry}
        now={fixedNow}
      />,
    );
    fireEvent.click(screen.getByTestId('air-status-quick-scan'));
    expect(onRetry).toHaveBeenCalledTimes(1);
    cleanup();

    // 3. ExposureBudgetWidget: clicking Outdoor source card highlights filter readout
    const breakdown = calculateExposureBudgetBreakdown(SAMPLE_PROFILE, hourly, undefined, 48);
    render(<ExposureBudgetWidget breakdown={breakdown} onOpenAssumptions={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Outdoor/i }));
    expect(screen.getByTestId('exposure-filter-readout')).toHaveTextContent(/Outdoor:/i);
    cleanup();

    // 4. DayPlannerWidget: marking selected block done & Jump to Now
    const blocks = resolveNonOverlappingBlocks(buildDailyPlannerBlocks(SAMPLE_PROFILE, null));
    render(<DayPlannerWidget blocks={blocks} now={fixedNow} />);
    const markBtn = screen.getByTestId('planner-mark-done-btn');
    expect(markBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(markBtn);
    expect(markBtn).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByTestId('planner-jump-now'));
    cleanup();

    // 5. StreakBalanceWidget: Quick Log button & heatmap cell inspection
    const onQuickLog = vi.fn();
    const summary = computeHabitSummary([], fixedNow);
    render(<StreakBalanceWidget summary={summary} onQuickLogHabit={onQuickLog} />);
    fireEvent.click(screen.getByTestId('quick-log-ventilation'));
    expect(onQuickLog).toHaveBeenCalledWith('ventilation');
    await waitFor(() => {
      const cells = screen.getAllByTestId('heatmap-cell');
      fireEvent.click(cells[0]);
      expect(screen.getByTestId('heatmap-day-inspector')).toBeInTheDocument();
    });
  });

  it('applies transition-all duration-300 to TelemetryBentoGrid containers and toggles grid order cleanly', () => {
    const hourly = makeHourly((h) => (h === 14 ? 22 : 170));
    const fixedNow = new Date(2026, 10, 27, 10, 0, 0);

    render(
      <TelemetryBentoGrid
        profile={SAMPLE_PROFILE}
        airQuality={{
          pm25: 170,
          aqi: 221,
          level: 'very_unhealthy',
          source: 'modelled',
          sourceLabel: 'Open-Meteo modelled',
          station: null,
          nearbyStations: [],
          timestamp: fixedNow.toISOString(),
          freshnessMinutes: 0,
          demoMode: true,
          demoReason: null,
          currentWeather: {
            tempC: 14,
            humidity: 68,
            windKmh: 4,
            windDirDeg: 280,
            precipMm: 0,
            inversionRisk: 'high',
            inversionProxyUsed: 'boundary_layer_height',
          },
          hourly,
          bestWindow: { startHour: 13, endHour: 15, avgPm25: 35 },
          worstWindow: { startHour: 7, endHour: 9, avgPm25: 190 },
        }}
        plan={null}
        loading={false}
        error={null}
        completedIds={[]}
        habitLog={[]}
        appThemeMode="dark"
        onToggleAction={vi.fn()}
        onRefresh={vi.fn()}
        onOpenAssumptions={vi.fn()}
        now={fixedNow}
      />,
    );

    const root = screen.getByTestId('telemetry-bento-root');
    const grid = screen.getByTestId('telemetry-bento-grid');
    const statusSlot = screen.getByTestId('bento-slot-status');

    expect(root.className).toContain('transition-all');
    expect(root.className).toContain('duration-300');
    expect(grid.className).toContain('transition-all');
    expect(grid.className).toContain('duration-300');
    expect(statusSlot.className).toContain('transition-all');
    expect(statusSlot.className).toContain('duration-300');

    const orderToggle = screen.getByTestId('bento-order-toggle');
    expect(orderToggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(orderToggle);
    expect(orderToggle).toHaveAttribute('aria-pressed', 'true');
  });

  it('triggers a subtle Tailwind duration-500 ease-in-out pulse/opacity flash on individual widget data changes and disables under prefers-reduced-motion', () => {
    vi.useFakeTimers();
    const fixedNow = new Date('2026-11-27T12:00:00Z');
    const onOpen = vi.fn();

    // Ensure reduced motion is off for the first assertion
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });

    const { rerender } = render(
      <AirStatusWidget
        pm25={145}
        aqi={198}
        level="unhealthy"
        updatedAtIso="2026-11-27T11:55:00Z"
        sourceName="Open-Meteo modelled"
        isDemo={false}
        actionsNeededCount={3}
        onOpenActions={onOpen}
        now={fixedNow}
      />,
    );

    const contentEl = screen.getByTestId('widget-refresh-content');
    const sheenEl = screen.getByTestId('widget-refresh-sheen');

    // Tailwind transition utilities with duration-500 ease-in-out and motion-reduce override
    expect(contentEl.className).toContain('transition-all');
    expect(contentEl.className).toContain('duration-500');
    expect(contentEl.className).toContain('ease-in-out');
    expect(contentEl.className).toContain('motion-reduce:transition-none');
    expect(sheenEl.className).toContain('transition-opacity');
    expect(sheenEl.className).toContain('duration-500');
    expect(sheenEl.className).toContain('ease-in-out');
    expect(sheenEl.className).toContain('motion-reduce:transition-none');

    // Initial mount must stay idle (no flash)
    expect(contentEl).toHaveAttribute('data-refreshing', 'false');
    expect(contentEl).toHaveAttribute('data-refresh-tick', '0');
    expect(contentEl.className).toContain('opacity-100');
    expect(sheenEl).toHaveAttribute('data-active', 'false');
    expect(sheenEl.className).toContain('opacity-0');

    // Re-rendering with identical data props (only a new clock tick) must NOT trigger a pulse
    rerender(
      <AirStatusWidget
        pm25={145}
        aqi={198}
        level="unhealthy"
        updatedAtIso="2026-11-27T11:55:00Z"
        sourceName="Open-Meteo modelled"
        isDemo={false}
        actionsNeededCount={3}
        onOpenActions={onOpen}
        now={new Date('2026-11-27T12:00:15Z')}
      />,
    );
    expect(screen.getByTestId('widget-refresh-content')).toHaveAttribute(
      'data-refreshing',
      'false',
    );
    expect(screen.getByTestId('widget-refresh-content')).toHaveAttribute('data-refresh-tick', '0');

    // Changing incoming PM2.5/AQI data triggers the opacity flash & subtle scale pulse without remounting
    rerender(
      <AirStatusWidget
        pm25={82}
        aqi={164}
        level="unhealthy"
        updatedAtIso="2026-11-27T12:00:00Z"
        sourceName="Open-Meteo modelled"
        isDemo={false}
        actionsNeededCount={2}
        onOpenActions={onOpen}
        now={fixedNow}
      />,
    );

    const updatedEl = screen.getByTestId('widget-refresh-content');
    const updatedSheen = screen.getByTestId('widget-refresh-sheen');
    expect(updatedEl).toBe(contentEl); // Same DOM node — zero remount / zero grid reflow
    expect(updatedEl).toHaveAttribute('data-refreshing', 'true');
    expect(updatedEl).toHaveAttribute('data-refresh-tick', '1');
    expect(updatedEl.className).toContain('opacity-80');
    expect(updatedEl.className).toContain('scale-[0.988]');
    expect(updatedSheen).toHaveAttribute('data-active', 'true');
    expect(updatedSheen.className).toContain('opacity-100');

    // Consecutive prop update increments tick and keeps pulse active
    rerender(
      <AirStatusWidget
        pm25={42}
        aqi={117}
        level="sensitive"
        updatedAtIso="2026-11-27T12:01:00Z"
        sourceName="Open-Meteo modelled"
        isDemo={false}
        actionsNeededCount={1}
        onOpenActions={onOpen}
        now={fixedNow}
      />,
    );
    expect(screen.getByTestId('widget-refresh-content')).toHaveAttribute('data-refresh-tick', '2');
    expect(screen.getByTestId('widget-refresh-content')).toHaveAttribute('data-refreshing', 'true');

    // Settles smoothly back to opacity-100 scale-100 after 500ms
    act(() => {
      vi.advanceTimersByTime(520);
    });
    expect(screen.getByTestId('widget-refresh-content')).toHaveAttribute(
      'data-refreshing',
      'false',
    );
    expect(screen.getByTestId('widget-refresh-content').className).toContain('opacity-100');
    expect(screen.getByTestId('widget-refresh-content').className).toContain('scale-100');
    expect(screen.getByTestId('widget-refresh-sheen')).toHaveAttribute('data-active', 'false');
    expect(screen.getByTestId('widget-refresh-sheen').className).toContain('opacity-0');

    cleanup();

    // Verify prefers-reduced-motion completely disables the pulse & flash animation
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)',
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });

    const { rerender: rerenderReduced } = render(
      <AirStatusWidget
        pm25={145}
        aqi={198}
        level="unhealthy"
        updatedAtIso="2026-11-27T11:55:00Z"
        sourceName="Open-Meteo modelled"
        isDemo={false}
        actionsNeededCount={3}
        onOpenActions={onOpen}
        now={fixedNow}
      />,
    );

    rerenderReduced(
      <AirStatusWidget
        pm25={60}
        aqi={153}
        level="unhealthy"
        updatedAtIso="2026-11-27T12:00:00Z"
        sourceName="Open-Meteo modelled"
        isDemo={false}
        actionsNeededCount={2}
        onOpenActions={onOpen}
        now={fixedNow}
      />,
    );

    expect(screen.getByTestId('widget-refresh-content')).toHaveAttribute(
      'data-refreshing',
      'false',
    );
    expect(screen.getByTestId('widget-refresh-content').className).toContain('opacity-100');
    expect(screen.getByTestId('widget-refresh-content').className).not.toContain('opacity-80');
    expect(screen.getByTestId('widget-refresh-sheen')).toHaveAttribute('data-active', 'false');
    expect(screen.getByTestId('widget-refresh-sheen').className).toContain('opacity-0');

    vi.useRealTimers();
  });

  it('displays India CPCB NAQI by default in TelemetryBentoGrid and switches to US AQI when selected', () => {
    const hourly = makeHourly(() => 44.8);
    const fixedNow = new Date(2026, 10, 28, 16, 30, 0);
    const baseAq = {
      pm25: 44.8,
      aqi: 124,
      level: 'sensitive' as const,
      source: 'modelled' as const,
      sourceLabel: 'Live model (Open-Meteo CAMS)',
      station: null,
      nearbyStations: [],
      timestamp: fixedNow.toISOString(),
      freshnessMinutes: 5,
      demoMode: false,
      demoReason: null,
      currentWeather: {
        tempC: 24,
        humidity: 52,
        windKmh: 8,
        windDirDeg: 280,
        precipMm: 0,
        inversionRisk: 'low' as const,
        inversionProxyUsed: 'boundary_layer_height' as const,
      },
      hourly,
      bestWindow: { startHour: 13, endHour: 15, avgPm25: 44.8 },
      worstWindow: { startHour: 7, endHour: 9, avgPm25: 44.8 },
    };

    const { rerender } = render(
      <TelemetryBentoGrid
        profile={SAMPLE_PROFILE}
        airQuality={baseAq}
        plan={null}
        loading={false}
        error={null}
        completedIds={[]}
        habitLog={[]}
        appThemeMode="light"
        aqiStandard="india"
        onToggleAction={vi.fn()}
        onRefresh={vi.fn()}
        onOpenAssumptions={vi.fn()}
        now={fixedNow}
      />,
    );

    expect(screen.getByTestId('air-status-category-badge')).toHaveTextContent(/Satisfactory/i);
    expect(screen.getByText(/India AQI/i)).toBeInTheDocument();

    rerender(
      <TelemetryBentoGrid
        profile={SAMPLE_PROFILE}
        airQuality={baseAq}
        plan={null}
        loading={false}
        error={null}
        completedIds={[]}
        habitLog={[]}
        appThemeMode="light"
        aqiStandard="us"
        onToggleAction={vi.fn()}
        onRefresh={vi.fn()}
        onOpenAssumptions={vi.fn()}
        now={fixedNow}
      />,
    );

    expect(screen.getByTestId('air-status-category-badge')).toHaveTextContent(/Sensitive Groups/i);
    expect(screen.getByText(/US AQI/i)).toBeInTheDocument();
  });
});
