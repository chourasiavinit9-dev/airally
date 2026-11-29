/**
 * Member-sensitivity PM2.5 thresholds, 24-hour timeline segmentation, and countdown logic
 * powering `AirStatusWidget` and `AirTimelineWidget`.
 */
import { HOURS_PER_DAY, MINUTES_PER_HOUR, SECONDS_PER_HOUR } from '../../lib/constants.ts';
import type { AqiLevel, ForecastHour } from '../../lib/types.ts';

const SENSITIVE_PM25_OFFSET_UGM3 = -12;
const NEXT_WINDOW_HORIZON_MINUTES = 120;
const SLICE_MINUTES_PER_SEGMENT = 60;

/** Household sensitivity tier selecting stricter PM2.5 thresholds for children and seniors. */
export type MemberProfileKind = 'child' | 'senior' | 'adult';

/** Simplified 5-band telemetry category mapped from detailed 6-band `AqiLevel`. */
export type TelemetryAqiCategory = 'good' | 'moderate' | 'poor' | 'severe' | 'hazardous';

/** Visual metadata (label, short code, non-colour symbol, SVG fill pattern) for a telemetry category. */
export interface CategoryMeta {
  category: TelemetryAqiCategory;
  label: string;
  shortCode: string;
  symbol: string;
  colorVar: string;
  pattern: 'solid' | 'diagonal' | 'dotted' | 'crosshatch' | 'vertical';
  headline: string;
  isHazardStripe: boolean;
}

/** Immutable display lookup table keyed by `TelemetryAqiCategory`. */
export const CATEGORY_META: Readonly<Record<TelemetryAqiCategory, CategoryMeta>> = {
  good: {
    category: 'good',
    label: 'Good',
    shortCode: 'GOOD',
    symbol: '✓',
    colorVar: 'var(--tw-good)',
    pattern: 'solid',
    headline: 'Air is good for outdoor routines',
    isHazardStripe: false,
  },
  moderate: {
    category: 'moderate',
    label: 'Moderate',
    shortCode: 'MOD',
    symbol: '◆',
    colorVar: 'var(--tw-moderate)',
    pattern: 'dotted',
    headline: 'Air is moderate — watch sensitive groups',
    isHazardStripe: false,
  },
  poor: {
    category: 'poor',
    label: 'Poor',
    shortCode: 'POOR',
    symbol: '▲',
    colorVar: 'var(--tw-poor)',
    pattern: 'diagonal',
    headline: 'Air is unhealthy for sensitive groups',
    isHazardStripe: false,
  },
  severe: {
    category: 'severe',
    label: 'Severe',
    shortCode: 'SEV',
    symbol: '■',
    colorVar: 'var(--tw-severe)',
    pattern: 'crosshatch',
    headline: 'Air is at severe smog risk',
    isHazardStripe: true,
  },
  hazardous: {
    category: 'hazardous',
    label: 'Hazardous',
    shortCode: 'HAZ',
    symbol: '✖',
    colorVar: 'var(--tw-hazardous)',
    pattern: 'vertical',
    headline: 'Air is hazardous — stay indoors',
    isHazardStripe: true,
  },
} as const;

/**
 * Member-profile safe PM2.5 thresholds (ug/m3) reflecting higher sensitivity
 * for children and seniors than healthy adults.
 */
const MEMBER_SAFE_PM25_THRESHOLD: Readonly<Record<MemberProfileKind, number>> = {
  child: 35,
  senior: 35,
  adult: 55,
} as const;

/** Maps 6-level `AqiLevel` enum onto the 5 telemetry widget severity bands. */
export function mapLevelToTelemetryCategory(level: AqiLevel): TelemetryAqiCategory {
  switch (level) {
    case 'good':
      return 'good';
    case 'moderate':
      return 'moderate';
    case 'sensitive':
    case 'unhealthy':
      return 'poor';
    case 'very_unhealthy':
      return 'severe';
    case 'hazardous':
      return 'hazardous';
  }
}

function classifyPm25ForMember(
  pm25: number,
  member: MemberProfileKind = 'adult',
): TelemetryAqiCategory {
  const sensitiveOffset = member === 'adult' ? 0 : SENSITIVE_PM25_OFFSET_UGM3;
  if (pm25 <= Math.max(12, 25 + sensitiveOffset)) return 'good';
  if (pm25 <= Math.max(30, 55 + sensitiveOffset)) return 'moderate';
  if (pm25 <= Math.max(75, 125 + sensitiveOffset)) return 'poor';
  if (pm25 <= 225) return 'severe';
  return 'hazardous';
}

/** Returns a sensitivity-aware plain headline describing current air safety. */
export function getStatusHeadline(level: AqiLevel, member: MemberProfileKind = 'adult'): string {
  if (level === 'sensitive') return 'Air is unhealthy for sensitive groups';
  if (level === 'unhealthy') {
    return member === 'adult'
      ? 'Air is unhealthy — limit outdoor effort'
      : 'Air is unhealthy for sensitive groups';
  }
  return CATEGORY_META[mapLevelToTelemetryCategory(level)].headline;
}

/** Single hourly block in the 24-hour stacked telemetry bar with classified risk and event tag. */
export interface TimelineSegment {
  hour: number;
  pm25: number;
  aqi: number;
  category: TelemetryAqiCategory;
  durationMinutes: number;
  eventTag: 'school_run' | 'cooking' | 'peak_traffic' | null;
}

interface SafeWindowCountdownBase {
  readonly label: string;
  readonly secondsRemaining: number;
  readonly formattedHms: string;
  readonly nextBlockSummary: {
    readonly goodMinutes: number;
    readonly cautionMinutes: number;
    readonly poorMinutes: number;
  };
  readonly bestWindowText: string;
  readonly worstWindowText: string;
}

/** Discriminated union describing current safe outdoor window status or upcoming countdown. */
export type SafeWindowCountdown =
  | (SafeWindowCountdownBase & { readonly mode: 'safe_now' })
  | (SafeWindowCountdownBase & { readonly mode: 'upcoming' })
  | (SafeWindowCountdownBase & {
      readonly mode: 'none_today';
      readonly secondsRemaining: 0;
      readonly formattedHms: '--:--:--';
    });

function formatHms(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / SECONDS_PER_HOUR);
  const mins = Math.floor((safe % SECONDS_PER_HOUR) / MINUTES_PER_HOUR);
  const secs = safe % MINUTES_PER_HOUR;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':');
}

/** Builds an ordered 24-segment hourly timeline tailored to household member sensitivity and school run. */
export function build24hTimelineSegments(
  hourly: ForecastHour[],
  member: MemberProfileKind,
  schoolRunHour: number | null = 8,
): TimelineSegment[] {
  const byHour = new Map<number, ForecastHour>();
  for (const h of hourly) {
    byHour.set(h.hour, h);
  }

  return Array.from({ length: HOURS_PER_DAY }, (_, hour) => {
    const entry = byHour.get(hour);
    const pm25 = entry ? entry.pm25 : 0;
    const aqi = entry ? entry.aqi : 0;
    const category = classifyPm25ForMember(pm25, member);

    let eventTag: TimelineSegment['eventTag'] = null;
    if (schoolRunHour !== null && hour === schoolRunHour) {
      eventTag = 'school_run';
    } else if (hour === 8 || hour === 13 || hour === 20) {
      eventTag = 'cooking';
    } else if (hour === 9 || hour === 18 || hour === 19) {
      eventTag = 'peak_traffic';
    }

    return {
      hour,
      pm25,
      aqi,
      category,
      durationMinutes: SLICE_MINUTES_PER_SEGMENT,
      eventTag,
    };
  });
}

/** Computes live countdown (`HH:MM:SS`) and next 2-hour minute breakdown for `AirTimelineWidget`. */
export function computeSafeWindowCountdown(params: {
  segments: TimelineSegment[];
  nowDate: Date;
  member: MemberProfileKind;
  bestWindow?: { startHour: number; endHour: number };
  worstWindow?: { startHour: number; endHour: number };
}): SafeWindowCountdown {
  const { segments, nowDate, member } = params;
  const nowHour = nowDate.getHours();
  const nowMinute = nowDate.getMinutes();
  const nowSecond = nowDate.getSeconds();
  const nowTotalSecs = nowHour * SECONDS_PER_HOUR + nowMinute * MINUTES_PER_HOUR + nowSecond;

  const safeThreshold = MEMBER_SAFE_PM25_THRESHOLD[member];
  const isHourSafe = (seg: TimelineSegment) => seg.pm25 <= safeThreshold;

  const currentSeg = segments.find((s) => s.hour === nowHour) ?? segments[0];
  const safeNow = currentSeg ? isHourSafe(currentSeg) : false;

  // Next 2-hour block breakdown for "57m · 24m · 26m" style summary (good / caution / poor)
  let goodMinutes = 0;
  let cautionMinutes = 0;
  let poorMinutes = 0;
  const minsRemainingInCurrentHour = Math.max(1, MINUTES_PER_HOUR - nowMinute);

  for (let offset = 0; offset < 3; offset++) {
    const h = (nowHour + offset) % HOURS_PER_DAY;
    const seg = segments.find((s) => s.hour === h);
    if (!seg) continue;
    const sliceMins =
      offset === 0
        ? minsRemainingInCurrentHour
        : offset === 1
          ? MINUTES_PER_HOUR
          : Math.max(
              0,
              NEXT_WINDOW_HORIZON_MINUTES - minsRemainingInCurrentHour - MINUTES_PER_HOUR,
            );
    if (sliceMins <= 0) continue;
    if (seg.category === 'good') goodMinutes += sliceMins;
    else if (seg.category === 'moderate') cautionMinutes += sliceMins;
    else poorMinutes += sliceMins;
  }

  let mode: SafeWindowCountdown['mode'] = 'none_today';
  let secondsRemaining = 0;
  let label = 'No safe outdoor window today';

  if (safeNow) {
    // Find when the current safe run ends
    let endHour = nowHour + 1;
    while (endHour < HOURS_PER_DAY) {
      const nextSeg = segments.find((s) => s.hour === endHour);
      if (!nextSeg || !isHourSafe(nextSeg)) break;
      endHour += 1;
    }
    mode = 'safe_now';
    secondsRemaining = Math.max(0, endHour * SECONDS_PER_HOUR - nowTotalSecs);
    label = `Safe now, ends in ${formatHms(secondsRemaining)}`;
  } else {
    // Find the next upcoming safe hour today
    const nextSafe = segments.find((s) => s.hour > nowHour && isHourSafe(s));
    if (nextSafe) {
      mode = 'upcoming';
      secondsRemaining = Math.max(0, nextSafe.hour * SECONDS_PER_HOUR - nowTotalSecs);
      label = `Next safe window in ${formatHms(secondsRemaining)}`;
    } else {
      mode = 'none_today';
      secondsRemaining = 0;
      label = 'No safe window today';
    }
  }

  const padH = (h: number) =>
    `${String(((h % HOURS_PER_DAY) + HOURS_PER_DAY) % HOURS_PER_DAY).padStart(2, '0')}:00`;
  const bestStart = params.bestWindow?.startHour ?? 13;
  const bestEnd = params.bestWindow?.endHour ?? 15;
  const worstStart = params.worstWindow?.startHour ?? 7;
  const worstEnd = params.worstWindow?.endHour ?? 9;

  const shared = {
    label,
    nextBlockSummary: {
      goodMinutes,
      cautionMinutes,
      poorMinutes,
    },
    bestWindowText: `${padH(bestStart)} to ${padH(bestEnd)}`,
    worstWindowText: `${padH(worstStart)} to ${padH(worstEnd)}`,
  };

  if (mode === 'none_today') {
    return {
      ...shared,
      mode: 'none_today',
      secondsRemaining: 0,
      formattedHms: '--:--:--',
    };
  }
  return {
    ...shared,
    mode,
    secondsRemaining,
    formattedHms: formatHms(secondsRemaining),
  };
}
