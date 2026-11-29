/**
 * Chrono-scheduled household day planner widget supporting both proportional Gantt timeline
 * and accessible vertical checklist views for low-exposure activity scheduling.
 */
import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Crosshair,
  Flame,
  Footprints,
  List,
  School,
  ShoppingBag,
  Wind,
} from 'lucide-react';
import {
  getPlayheadPercent,
  resolveNonOverlappingBlocks,
  type PlannerBlock,
  type PlannerBlockKind,
} from '../../lib/planner.ts';
import {
  usePrefersReducedMotion,
  WidgetFrame,
  type WidgetSizeVariant,
  type WidgetState,
} from './WidgetFrame.tsx';

/** Props accepted by `DayPlannerWidget`. */
export interface DayPlannerWidgetProps {
  blocks: PlannerBlock[];
  now?: Date;
  defaultView?: 'timeline' | 'list';
  status?: WidgetState;
  isStale?: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  size?: WidgetSizeVariant;
  onExpand?: () => void;
  entranceDelayMs?: number;
}

function getKindIcon(kind: PlannerBlockKind) {
  switch (kind) {
    case 'school_run':
      return School;
    case 'outdoor_play':
      return Footprints;
    case 'errands':
      return ShoppingBag;
    case 'ventilation':
      return Wind;
    case 'cooking':
      return Flame;
  }
}

function getSeverityStyle(severity: PlannerBlock['severity']): {
  bg: string;
  border: string;
  text: string;
  tag: string;
} {
  if (severity === 'good') {
    return {
      bg: 'rgba(16, 185, 129, 0.18)',
      border: 'var(--tw-good)',
      text: 'var(--tw-text)',
      tag: '✓ Cleaner',
    };
  }
  if (severity === 'caution') {
    return {
      bg: 'rgba(245, 158, 11, 0.18)',
      border: 'var(--tw-moderate)',
      text: 'var(--tw-text)',
      tag: '◆ Caution',
    };
  }
  return {
    bg: 'rgba(239, 68, 68, 0.2)',
    border: 'var(--tw-severe)',
    text: 'var(--tw-text)',
    tag: '▲ Peak',
  };
}

const DayPlannerWidgetInner: React.FC<DayPlannerWidgetProps> = ({
  blocks,
  now,
  defaultView = 'timeline',
  status = 'ready',
  isStale = false,
  errorMessage,
  onRetry,
  size = 'standard',
  onExpand,
  entranceDelayMs = 0,
}) => {
  const reducedMotion = usePrefersReducedMotion();
  const [viewMode, setViewMode] = useState<'timeline' | 'list'>(defaultView);
  const [clockNow, setClockNow] = useState<Date>(() => now ?? new Date());
  const [doneBlockIds, setDoneBlockIds] = useState<string[]>([]);
  const effectiveNow = now ?? clockNow;
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (now || reducedMotion) return;
    const id = window.setInterval(() => setClockNow(new Date()), 60000);
    return () => window.clearInterval(id);
  }, [now, reducedMotion]);

  const safeBlocks = useMemo(() => resolveNonOverlappingBlocks(blocks), [blocks]);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(
    () => safeBlocks[0]?.id ?? null,
  );

  const selectedBlock = safeBlocks.find((b) => b.id === selectedBlockId) ?? safeBlocks[0] ?? null;

  const derivedStatus: WidgetState =
    status !== 'ready' ? status : safeBlocks.length === 0 ? 'empty' : 'ready';

  const playheadPct = getPlayheadPercent(effectiveNow);
  const dateLabel = effectiveNow.toLocaleDateString('en-US', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  // Focus timeline window from 06:00 (360m) to 22:00 (1320m) = 16 hours (960m)
  const WINDOW_START_MIN = 6 * 60;
  const WINDOW_END_MIN = 22 * 60;
  const WINDOW_SPAN_MIN = WINDOW_END_MIN - WINDOW_START_MIN;
  const hoursTicks = [6, 8, 10, 12, 14, 16, 18, 20, 22];

  const nowMinutes = effectiveNow.getHours() * 60 + effectiveNow.getMinutes();
  const clampedPlayheadInWindow = Math.max(
    0,
    Math.min(100, ((nowMinutes - WINDOW_START_MIN) / WINDOW_SPAN_MIN) * 100),
  );

  const scrollByDelta = (deltaPx: number) => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (typeof el.scrollBy === 'function') {
      el.scrollBy({
        left: deltaPx,
        behavior: reducedMotion ? 'auto' : 'smooth',
      });
    } else {
      el.scrollLeft += deltaPx;
    }
  };

  const scrollToNow = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const targetLeft = Math.max(
      0,
      (clampedPlayheadInWindow / 100) * el.scrollWidth - el.clientWidth / 2,
    );
    if (typeof el.scrollTo === 'function') {
      el.scrollTo({
        left: targetLeft,
        behavior: reducedMotion ? 'auto' : 'smooth',
      });
    } else {
      el.scrollLeft = targetLeft;
    }
  };

  // Scroll timeline cleanly with keyboard Left / Right arrow keys
  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      scrollByDelta(120);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      scrollByDelta(-120);
    }
  };

  const toggleBlockDone = (id: string) => {
    setDoneBlockIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const dataSignature = useMemo(() => {
    if (safeBlocks.length === 0) return undefined;
    return safeBlocks
      .map((b) => `${b.id}:${b.startMinute}-${b.endMinute}:${b.severity}:${b.title}`)
      .join('|');
  }, [safeBlocks]);

  return (
    <WidgetFrame
      title="Day Air Planner"
      srTitle="Day planner showing safe routine time blocks and why each time was chosen"
      status={derivedStatus}
      isStale={isStale}
      emptyMessage="No routine blocks scheduled yet."
      errorMessage={errorMessage}
      onRetry={onRetry}
      size={size}
      onExpand={onExpand}
      entranceDelayMs={entranceDelayMs}
      dataSignature={dataSignature}
    >
      {/* Header: Date + Scroll/Now Controls + Accessible List View Fallback Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2">
          <CalendarClock className="w-4 h-4 text-[var(--tw-accent)]" aria-hidden="true" />
          <span className="text-base font-bold text-[var(--tw-text)]">{dateLabel}</span>
          <span className="telemetry-mono text-[11px] text-[var(--tw-muted)]">
            {doneBlockIds.length}/{safeBlocks.length} done
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {viewMode === 'timeline' && (
            <div className="inline-flex items-center rounded-xl border border-[var(--tw-card-border)] bg-[var(--tw-surface-well)] p-0.5">
              <button
                type="button"
                onClick={() => scrollByDelta(-160)}
                aria-label="Scroll timeline earlier"
                className="min-w-[34px] min-h-[38px] inline-flex items-center justify-center rounded-lg text-[var(--tw-muted)] hover:text-[var(--tw-text)] active:scale-95 transition-all cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                data-testid="planner-jump-now"
                onClick={scrollToNow}
                aria-label="Jump to current time"
                title="Jump to Now playhead"
                className="min-h-[38px] px-2 inline-flex items-center gap-1 rounded-lg text-[10px] font-semibold text-[var(--tw-accent)] hover:bg-white/5 active:scale-95 transition-all cursor-pointer"
              >
                <Crosshair className="w-3 h-3" aria-hidden="true" />
                <span>Now</span>
              </button>
              <button
                type="button"
                onClick={() => scrollByDelta(160)}
                aria-label="Scroll timeline later"
                className="min-w-[34px] min-h-[38px] inline-flex items-center justify-center rounded-lg text-[var(--tw-muted)] hover:text-[var(--tw-text)] active:scale-95 transition-all cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          <button
            type="button"
            data-testid="planner-view-toggle"
            aria-pressed={viewMode === 'list'}
            onClick={() => setViewMode((v) => (v === 'timeline' ? 'list' : 'timeline'))}
            className="min-h-[44px] px-3 rounded-xl border border-[var(--tw-card-border)] bg-[var(--tw-surface-well)] text-xs font-semibold text-[var(--tw-accent)] inline-flex items-center gap-1.5 hover:border-[var(--tw-accent)] active:scale-95 transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] cursor-pointer"
          >
            <List className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{viewMode === 'list' ? 'Timeline view' : 'List view'}</span>
          </button>
        </div>
      </div>

      {viewMode === 'list' ? (
        /* Accessible List-View Fallback (Screen Readers & Data-Saver Mode) */
        <ol
          data-testid="planner-list-view"
          className="telemetry-panel-reveal space-y-2 overflow-y-auto max-h-56 pr-1"
        >
          {safeBlocks.map((block) => {
            const Icon = getKindIcon(block.kind);
            const sev = getSeverityStyle(block.severity);
            const isDone = doneBlockIds.includes(block.id);
            return (
              <li
                key={block.id}
                className={`rounded-xl p-2.5 border transition-colors duration-150 ${
                  isDone
                    ? 'bg-emerald-500/10 border-emerald-500/40'
                    : 'bg-[var(--tw-surface-well)] border-[var(--tw-card-border)]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    aria-pressed={isDone}
                    onClick={() => toggleBlockDone(block.id)}
                    className="flex items-center gap-1.5 font-semibold text-xs text-[var(--tw-text)] text-left cursor-pointer"
                  >
                    {isDone ? (
                      <CheckCircle2
                        className="w-4 h-4 text-[var(--tw-good)] shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <Circle
                        className="w-4 h-4 text-[var(--tw-muted)] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <Icon
                      className="w-3.5 h-3.5 text-[var(--tw-accent)] shrink-0"
                      aria-hidden="true"
                    />
                    <span className={isDone ? 'line-through text-[var(--tw-muted)]' : ''}>
                      {block.title}
                    </span>
                  </button>
                  <div className="flex items-center gap-1.5">
                    <span className="telemetry-mono text-[11px] font-bold text-[var(--tw-text)]">
                      {block.timeLabel}
                    </span>
                    <span
                      className="text-[10px] font-semibold px-1.5 py-0.5 rounded border"
                      style={{ borderColor: sev.border, color: sev.border }}
                    >
                      {sev.tag}
                    </span>
                  </div>
                </div>
                <p className="text-[11px] text-[var(--tw-muted)] mt-1 leading-snug">
                  <strong className="text-[var(--tw-text)]">Why this time:</strong> {block.reason}
                </p>
              </li>
            );
          })}
        </ol>
      ) : (
        /* Horizontal Scrollable Time Grid with Live Glowing "Now" Playhead */
        <div className="telemetry-panel-reveal">
          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- WCAG 2.1.1 arrow-key scroll handler on scrollable container */}
          <div
            ref={scrollContainerRef}
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- WCAG 2.1.1 keyboard-focusable horizontal scroll container (overflow-x-auto)
            tabIndex={0}
            role="region"
            aria-label="Scrollable daily timeline grid. Use left and right arrow keys to scroll."
            onKeyDown={handleGridKeyDown}
            className="relative overflow-x-auto rounded-xl bg-[var(--tw-surface-well)] border border-[var(--tw-card-border)] p-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)]"
          >
            <div className="relative min-w-[680px] h-32">
              {/* Vertical Hourly Grid Lines */}
              {hoursTicks.map((hr) => {
                const leftPct = ((hr * 60 - WINDOW_START_MIN) / WINDOW_SPAN_MIN) * 100;
                return (
                  <div
                    key={hr}
                    className="absolute top-0 bottom-5 border-l border-[var(--tw-grid-line)]"
                    style={{ left: `${leftPct}%` }}
                    aria-hidden="true"
                  >
                    <span className="absolute -bottom-5 -translate-x-1/2 telemetry-mono text-[10px] text-[var(--tw-muted)]">
                      {String(hr).padStart(2, '0')}:00
                    </span>
                  </div>
                );
              })}

              {/* Non-Overlapping Routine Blocks across 3 visual lanes */}
              {safeBlocks.map((block, idx) => {
                const Icon = getKindIcon(block.kind);
                const sev = getSeverityStyle(block.severity);
                const clampedStart = Math.max(WINDOW_START_MIN, block.startMinute);
                const clampedEnd = Math.min(WINDOW_END_MIN, block.endMinute);
                const leftPct = ((clampedStart - WINDOW_START_MIN) / WINDOW_SPAN_MIN) * 100;
                const widthPct = Math.max(
                  11,
                  ((Math.max(clampedStart + 35, clampedEnd) - clampedStart) / WINDOW_SPAN_MIN) *
                    100,
                );
                const topPx = block.lane * 34 + 4;
                const isSelected = selectedBlock?.id === block.id;
                const isDone = doneBlockIds.includes(block.id);

                return (
                  <button
                    key={block.id}
                    type="button"
                    data-testid={`planner-block-${block.id}`}
                    aria-pressed={isSelected}
                    onClick={() => setSelectedBlockId(block.id)}
                    style={{
                      left: `${leftPct}%`,
                      width: `${Math.min(100 - leftPct, widthPct)}%`,
                      top: `${topPx}px`,
                      backgroundColor: isDone ? 'rgba(16, 185, 129, 0.24)' : sev.bg,
                      borderColor: isDone ? 'var(--tw-good)' : sev.border,
                      animationDelay: `${idx * 65}ms`,
                    }}
                    className={`telemetry-panel-reveal absolute min-h-[30px] px-2 py-1 rounded-lg border text-left flex items-center gap-1.5 truncate transition-transform duration-150 hover:-translate-y-0.5 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] cursor-pointer ${
                      isSelected ? 'ring-2 ring-[var(--tw-accent)] shadow-md z-10' : ''
                    }`}
                  >
                    {isDone ? (
                      <CheckCircle2
                        className="w-3 h-3 text-[var(--tw-good)] shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
                    )}
                    <span
                      className={`text-[11px] font-semibold truncate ${
                        isDone ? 'line-through text-[var(--tw-muted)]' : 'text-[var(--tw-text)]'
                      }`}
                    >
                      {block.title}
                    </span>
                  </button>
                );
              })}

              {/* Live Glowing White "Now" Playhead */}
              <div
                data-testid="planner-now-playhead"
                data-playhead-percent={playheadPct}
                aria-hidden="true"
                style={{ left: `${clampedPlayheadInWindow}%` }}
                className="telemetry-playhead-glow pointer-events-none absolute top-0 bottom-4 w-0.5 bg-white transition-[left] duration-500 ease-out"
              >
                <span className="absolute -top-1 -left-[4px] w-0 h-0 border-l-[5px] border-l-transparent border-r-[5px] border-r-transparent border-t-[6px] border-t-white" />
                <span className="absolute -bottom-1 -left-[4px] w-0 h-0 border-l-[5px] border-l-transparent border-r-[5px] border-r-transparent border-b-[6px] border-b-white" />
              </div>
            </div>
          </div>

          {/* Selected Block "Why this time" Callout with Mark Done Control */}
          {selectedBlock && (
            <div
              key={selectedBlock.id}
              data-testid="planner-why-callout"
              className="telemetry-panel-reveal mt-2.5 rounded-xl bg-[var(--tw-surface-well)] border border-[var(--tw-card-border)] px-3 py-2 text-[11px] leading-snug"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-0.5">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-[var(--tw-text)]">{selectedBlock.title}</span>
                  <span className="telemetry-mono text-[10px] font-semibold text-[var(--tw-accent)]">
                    {selectedBlock.timeLabel}
                  </span>
                </div>

                <button
                  type="button"
                  data-testid="planner-mark-done-btn"
                  aria-pressed={doneBlockIds.includes(selectedBlock.id)}
                  onClick={() => toggleBlockDone(selectedBlock.id)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-semibold transition-all duration-150 active:scale-95 cursor-pointer ${
                    doneBlockIds.includes(selectedBlock.id)
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-[var(--tw-good)]'
                      : 'border-[var(--tw-card-border)] bg-white/5 text-[var(--tw-text)] hover:border-[var(--tw-accent)]'
                  }`}
                >
                  {doneBlockIds.includes(selectedBlock.id) ? (
                    <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                  ) : (
                    <Circle className="w-3 h-3" aria-hidden="true" />
                  )}
                  <span>{doneBlockIds.includes(selectedBlock.id) ? 'Done' : 'Mark done'}</span>
                </button>
              </div>
              <p className="text-[var(--tw-muted)]">
                <strong className="text-[var(--tw-text)]">Why this time:</strong>{' '}
                {selectedBlock.reason}
              </p>
            </div>
          )}
        </div>
      )}
    </WidgetFrame>
  );
};

/** Memoized daily activity planner widget switching between timeline and list views. */
export const DayPlannerWidget = memo(DayPlannerWidgetInner);
