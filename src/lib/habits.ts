import { z } from 'zod';

export const HabitAxisSchema = z.enum([
  'commute',
  'cooking',
  'ventilation',
  'mask',
  'community',
]);
export type HabitAxis = z.infer<typeof HabitAxisSchema>;

export const HabitDayEntrySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  completedCount: z.number().int().min(0).max(20),
  axes: z.object({
    commute: z.number().int().min(0).max(5).default(0),
    cooking: z.number().int().min(0).max(5).default(0),
    ventilation: z.number().int().min(0).max(5).default(0),
    mask: z.number().int().min(0).max(5).default(0),
    community: z.number().int().min(0).max(5).default(0),
  }),
});
export type HabitDayEntry = z.infer<typeof HabitDayEntrySchema>;

export const HabitLogSchema = z.array(HabitDayEntrySchema);
export type HabitLog = z.infer<typeof HabitLogSchema>;

export const STORAGE_HABIT_LOG_KEY = 'airally_habit_log_v1';

export interface RadarAxisScore {
  axis: HabitAxis;
  label: string;
  score: number; // strictly bounded [0, 1]
  percent: number;
}

export interface HeatmapCell {
  date: string;
  completedCount: number;
  level: 0 | 1 | 2 | 3; // 0=none, 1=light, 2=moderate, 3=strong
  patternLabel: string;
}

export interface HabitSummary {
  totalCompletedActions: number;
  activeDaysCount: number;
  currentStreak: number;
  bestStreak: number;
  heatmap: HeatmapCell[];
  radarScores: RadarAxisScore[];
}

export function formatIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function readHabitLogFromStorage(): HabitLog {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_HABIT_LOG_KEY);
    if (!raw) return [];
    const parsed = HabitLogSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export function writeHabitLogToStorage(log: HabitLog): void {
  if (typeof window === 'undefined') return;
  const validated = HabitLogSchema.safeParse(log);
  if (!validated.success) return;
  try {
    localStorage.setItem(STORAGE_HABIT_LOG_KEY, JSON.stringify(validated.data));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Pure deterministic calculation of streaks, 35-day contribution heatmap,
 * and 5-axis radar scores strictly bounded in [0, 1].
 */
export function computeHabitSummary(
  rawLog: HabitLog,
  referenceDate: Date = new Date(),
  heatmapDays = 35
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
    if (prevTime !== null && Math.round((t - prevTime) / 86400000) === 1) {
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
  for (let i = 0; i < 365; i++) {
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
      level === 0 ? 'None' : level === 1 ? '1 action' : level === 2 ? `${count} actions` : `${count}+ actions`;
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
  }
): HabitLog {
  const todayStr = formatIsoDate(params.today ?? new Date());
  const axes = {
    commute: Math.min(5, Math.max(0, params.extraAxes?.commute ?? 0)),
    cooking: Math.min(5, Math.max(0, params.extraAxes?.cooking ?? 0)),
    ventilation: Math.min(5, Math.max(0, params.extraAxes?.ventilation ?? 0)),
    mask: Math.min(5, Math.max(0, params.extraAxes?.mask ?? 0)),
    community: Math.min(5, Math.max(0, params.joinedPledgesCount + (params.extraAxes?.community ?? 0))),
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
    params.completedCategories.length + (params.joinedPledgesCount > 0 ? 1 : 0) + extraCount
  );

  const filtered = existing.filter((e) => e.date !== todayStr);
  return [...filtered, { date: todayStr, completedCount, axes }].sort((a, b) =>
    a.date.localeCompare(b.date)
  );
}

/**
 * Increment a single habit axis for today (capped at 5/axis and 20 total/day)
 * so users can interactively log clean-air habits directly inside StreakBalanceWidget.
 */
export function incrementTodayHabitAxis(
  existing: HabitLog,
  axis: HabitAxis,
  today: Date = new Date()
): HabitLog {
  const todayStr = formatIsoDate(today);
  const current = existing.find((e) => e.date === todayStr) ?? {
    date: todayStr,
    completedCount: 0,
    axes: { commute: 0, cooking: 0, ventilation: 0, mask: 0, community: 0 },
  };

  const nextEntry: HabitDayEntry = {
    date: todayStr,
    completedCount: Math.min(20, current.completedCount + 1),
    axes: {
      ...current.axes,
      [axis]: Math.min(5, current.axes[axis] + 1),
    },
  };

  const filtered = existing.filter((e) => e.date !== todayStr);
  return [...filtered, nextEntry].sort((a, b) => a.date.localeCompare(b.date));
}
