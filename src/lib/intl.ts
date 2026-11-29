/**
 * Intl helpers for locale-aware number, date, and plural formatting.
 * AQI / PM2.5 metrics always use Latin digits for data comparability.
 */
import type { Language } from '../../lib/types.ts';

const LOCALE_MAP: Record<Language, string> = {
  en: 'en-IN',
  hi: 'hi-IN',
  bn: 'bn-IN',
};

/** Format a general number in the user's locale (e.g. 1,23,456). */
export function formatNumber(n: number, lang: Language, opts?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(LOCALE_MAP[lang], opts).format(n);
}

/**
 * Format an air-quality metric (PM2.5, AQI) always using Latin digits
 * and dot decimal so the number stays comparable across languages.
 */
export function formatAqiNumber(n: number, decimals = 1): string {
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    numberingSystem: 'latn',
  }).format(n);
}

/** Format an integer AQI value (no decimals). */
export function formatAqiInt(n: number): string {
  return new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 0,
    numberingSystem: 'latn',
  }).format(n);
}

/** Format a date in the user's locale. */
export function formatDate(d: Date, lang: Language, opts?: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(LOCALE_MAP[lang], opts).format(d);
}

/** Format a time (hours + minutes) in the user's locale. */
export function formatTime(d: Date, lang: Language): string {
  return new Intl.DateTimeFormat(LOCALE_MAP[lang], {
    hour: 'numeric',
    minute: '2-digit',
  }).format(d);
}

/** Plural form for a count using Intl.PluralRules. */
export function pluralForm(
  n: number,
  lang: Language,
  forms: Partial<Record<Intl.LDMLPluralRule, string>> & { other: string },
): string {
  const rule = new Intl.PluralRules(LOCALE_MAP[lang]).select(n);
  return forms[rule] ?? forms.other;
}
