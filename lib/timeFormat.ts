/**
 * Pure hour formatting helpers shared by server plan text generators and React views.
 */
import { HOURS_PER_DAY } from './constants.ts';

function normalizeHour(hour: number): number {
  return ((Math.floor(hour) % HOURS_PER_DAY) + HOURS_PER_DAY) % HOURS_PER_DAY;
}

/** Formats an hour (0–23) as a compact 12-hour label (e.g. `"12a"`, `"1p"`). */
export function formatHourShort(hour: number): string {
  const h = normalizeHour(hour);
  if (h === 0) return '12a';
  if (h < 12) return `${h}a`;
  if (h === 12) return '12p';
  return `${h - 12}p`;
}

/** Formats an hour (0–23) as a 12-hour clock label (e.g. `"1:00 PM"`). */
export function formatHourFull(hour: number): string {
  const h = normalizeHour(hour);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:00 ${suffix}`;
}

/** Formats a `[start, end]` hour window as `"H:00 AM/PM – H:00 AM/PM"`. */
export function formatHourRange(startHour: number, endHour: number): string {
  return `${formatHourFull(startHour)} – ${formatHourFull(endHour)}`;
}

/** Formats an hour (0–23) as a zero-padded 24-hour clock string (e.g. `"08:00"`, `"13:00"`). */
export function formatHour24(hour: number): string {
  return `${String(normalizeHour(hour)).padStart(2, '0')}:00`;
}
