/**
 * Deterministic `localStorage`-backed habit tracking, streak computation,
 * 35-day heatmap matrix, and bounded `[0, 1]` 5-axis radar scoring.
 */
import { z } from 'zod';
import { MS_PER_DAY } from '../../lib/constants.ts';
import { isRecord, safeJsonParse } from '../../lib/json.ts';
import { writeStorageJson } from './browserApis.ts';

const DEFAULT_HEATMAP_DAYS = 35;
const MAX_STREAK_LOOKBACK_DAYS = 365;

/** Zod enum validating the 5 tracked smog-protection habit axes. */
export const HabitAxisSchema = z.enum(['commute', 'cooking', 'ventilation', 'mask', 'community']);
/** Union type of the 5 habit axes (`commute`, `cooking`, `ventilation`, `mask`, `community`). */
export type HabitAxis = z.infer<typeof HabitAxisSchema>;

/** Validated single-day persisted habit log entry (`YYYY-MM-DD`). */
export interface HabitDayEntry {
  date: string;
  completedCount: number;
  axes: Record<HabitAxis, number>;
}
/** Ordered array of persisted daily habit log entries. */
export type HabitLog = HabitDayEntry[];

const isAxisInt = (v: unknown, max = 5): boolean =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max;

function normalizeHabitEntry(entry: HabitDayEntry): HabitDayEntry {
  return {
    date: entry.date,
    completedCount: entry.completedCount,
    axes: {
      commute: entry.axes.commute ?? 0,
      cooking: entry.axes.cooking ?? 0,
      ventilation: entry.axes.ventilation ?? 0,
      mask: entry.axes.mask ?? 0,
      community: entry.axes.community ?? 0,
    },
  };
}

/** Zod validator for a single day's habit entry, defaulting omitted axes cleanly to `0`. */
export const HabitDayEntrySchema: z.ZodType<HabitDayEntry, unknown> = z
  .custom<HabitDayEntry>((val) => {
    if (!isRecord(val) || typeof val.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(val.date)) {
      return false;
    }
    if (!isAxisInt(val.completedCount, 20) || !isRecord(val.axes)) return false;
    const axes = val.axes;
    return HabitAxisSchema.options.every((k) => axes[k] === undefined || isAxisInt(axes[k]));
  })
  .transform(normalizeHabitEntry);

/** Zod validator for the persisted habit log array with normalized axis defaults. */
export const HabitLogSchema: z.ZodType<HabitLog, unknown> = z
  .custom<HabitLog>(
    (val) => Array.isArray(val) && val.every((x) => HabitDayEntrySchema.safeParse(x).success),
  )
  .transform((entries) => entries.map(normalizeHabitEntry));

const STORAGE_HABIT_LOG_KEY = 'airally_habit_log_v1';

/** Normalized `[0, 1]` score and percentage for one radar axis in `HabitRadarVisual`. */
export interface RadarAxisScore {
  axis: HabitAxis;
  label: string;
  score: number; // strictly bounded [0, 1]
  percent: number;
}

/** Single day cell in the 35-day activity heatmap with accessible intensity label. */
export interface HeatmapCell {
  date: string;
  completedCount: number;
  level: 0 | 1 | 2 | 3; // 0=none, 1=light, 2=moderate, 3=strong
  patternLabel: string;
}

/** Aggregated streaks, heatmap cells, and 5-axis radar scores consumed by `StreakBalanceWidget`. */
export interface HabitSummary {
  totalCompletedActions: number;
  activeDaysCount: number;
  currentStreak: number;
  bestStreak: number;
  heatmap: HeatmapCell[];
  radarScores: RadarAxisScore[];
}

/** Formats a local `Date` instance as an ISO `YYYY-MM-DD` storage key. */
export function formatIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Reads and validates the browser habit log from `localStorage`, returning `[]` on error. */
export function readHabitLogFromStorage(): HabitLog {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_HABIT_LOG_KEY);
    if (!raw) return [];
    return safeJsonParse(raw, HabitLogSchema) ?? [];
  } catch {
    return [];
  }
}

/** Validates and persists the habit log array cleanly to `localStorage`. */
export function writeHabitLogToStorage(log: HabitLog): void {
  const validated = HabitLogSchema.safeParse(log);
  if (!validated.success) return;
  writeStorageJson(STORAGE_HABIT_LOG_KEY, validated.data);
}

/**
 * Pure deterministic calculation of streaks, 35-day contribution heatmap,
 * and 5-axis radar scores strictly bounded in [0, 1].
 */
export function computeHabitSummary(
  rawLog: HabitLog,
  referenceDate: Date = new Date(),
  heatmapDays = DEFAULT_HEATMAP_DAYS,
): HabitSummary {
  const parsed = HabitLogSchema.safeParse(rawLog);
  const log = parsed.success ? parsed.data : [];

  const byDate = new Map<string, HabitDayEntry>();
  for (const entry of log) {
    byDate.set(entry.date, entry);
  }

  let totalCompletedActions = 0;
  let activeDaysCount = 0;

  const axisTotals: Record<HabitAxis, number> = {
    commute: 0,
    cooking: 0,
    ventilation: 0,
    mask: 0,
    community: 0,
  };

  const sortedActiveDates: string[] = [];
  for (const entry of byDate.values()) {
    totalCompletedActions += entry.completedCount;
    if (entry.completedCount > 0) {
      activeDaysCount += 1;
      sortedActiveDates.push(entry.date);
    }
    axisTotals.commute += entry.axes.commute;
    axisTotals.cooking += entry.axes.cooking;
    axisTotals.ventilation += entry.axes.ventilation;
    axisTotals.mask += entry.axes.mask;
    axisTotals.community += entry.axes.community;
  }

  sortedActiveDates.sort();

  // Compute best consecutive-day streak
  let bestStreak = 0;
  let running = 0;
  let prevTime: number | null = null;
  for (const iso of sortedActiveDates) {
    const t = Date.parse(`${iso}T00:00:00Z`);
    if (prevTime !== null && Math.round((t - prevTime) / MS_PER_DAY) === 1) {
      running += 1;
    } else {
      running = 1;
    }
    if (running > bestStreak) bestStreak = running;
    prevTime = t;
  }

  // Compute current streak ending today (or yesterday)
  let currentStreak = 0;
  const cursor = new Date(referenceDate);
  cursor.setHours(12, 0, 0, 0);
  for (let i = 0; i < MAX_STREAK_LOOKBACK_DAYS; i++) {
    const key = formatIsoDate(cursor);
    const entry = byDate.get(key);
    if (entry && entry.completedCount > 0) {
      currentStreak += 1;
      cursor.setDate(cursor.getDate() - 1);
    } else if (i === 0) {
      // Allow today to still be in progress if yesterday was active
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }

  // Build contribution heatmap for the last `heatmapDays` days
  const heatmap: HeatmapCell[] = [];
  const start = new Date(referenceDate);
  start.setHours(12, 0, 0, 0);
  start.setDate(start.getDate() - (heatmapDays - 1));

  for (let i = 0; i < heatmapDays; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const key = formatIsoDate(d);
    const count = byDate.get(key)?.completedCount ?? 0;
    const level: 0 | 1 | 2 | 3 = count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : 3;
    const patternLabel =
      level === 0
        ? 'None'
        : level === 1
          ? '1 action'
          : level === 2
            ? `${count} actions`
            : `${count}+ actions`;
    heatmap.push({ date: key, completedCount: count, level, patternLabel });
  }

  // Normalize 5 radar axes strictly into [0, 1] against a realistic 7-day weekly target of 7 actions/axis
  const weeklyTarget = Math.max(4, Math.min(14, Math.max(activeDaysCount, 7)));
  const clamp01 = (v: number) => Math.max(0, Math.min(1, Math.round(v * 100) / 100));

  const axisMeta: Array<{ axis: HabitAxis; label: string }> = [
    { axis: 'commute', label: 'Commute' },
    { axis: 'cooking', label: 'Cooking' },
    { axis: 'ventilation', label: 'Ventilation' },
    { axis: 'mask', label: 'Mask/Protection' },
    { axis: 'community', label: 'Community' },
  ];

  const radarScores: RadarAxisScore[] = axisMeta.map(({ axis, label }) => {
    const score = clamp01(axisTotals[axis] / weeklyTarget);
    return {
      axis,
      label,
      score,
      percent: Math.round(score * 100),
    };
  });

  return {
    totalCompletedActions,
    activeDaysCount,
    currentStreak,
    bestStreak,
    heatmap,
    radarScores,
  };
}

/**
 * Build a deterministic, honest today-update entry when the user checks off plan actions or pledges.
 */
export function upsertTodayHabitEntry(
  existing: HabitLog,
  params: {
    completedCategories: string[];
    joinedPledgesCount: number;
    extraAxes?: Partial<Record<HabitAxis, number>>;
    today?: Date;
  },
): HabitLog {
  const clampAxis = (n?: number) => Math.min(5, Math.max(0, n ?? 0));
  const todayStr = formatIsoDate(params.today ?? new Date());
  const axes = {
    commute: clampAxis(params.extraAxes?.commute),
    cooking: clampAxis(params.extraAxes?.cooking),
    ventilation: clampAxis(params.extraAxes?.ventilation),
    mask: clampAxis(params.extraAxes?.mask),
    community: clampAxis(params.joinedPledgesCount + (params.extraAxes?.community ?? 0)),
  };

  for (const cat of params.completedCategories) {
    if (cat === 'commute' || cat === 'outdoor') axes.commute = Math.min(5, axes.commute + 1);
    else if (cat === 'cooking') axes.cooking = Math.min(5, axes.cooking + 1);
    else if (cat === 'ventilation') axes.ventilation = Math.min(5, axes.ventilation + 1);
    else if (cat === 'mask' || cat === 'vulnerable') axes.mask = Math.min(5, axes.mask + 1);
  }

  const extraCount = Object.values(params.extraAxes ?? {}).reduce((sum, n) => sum + (n ?? 0), 0);
  const completedCount = Math.min(
    20,
    params.completedCategories.length + (params.joinedPledgesCount > 0 ? 1 : 0) + extraCount,
  );

  const filtered = existing.filter((e) => e.date !== todayStr);
  return [...filtered, { date: todayStr, completedCount, axes }].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
}
