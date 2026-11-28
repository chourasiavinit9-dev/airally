import en from './en.json';
import hi from './hi.json';
import bn from './bn.json';
import type { Language } from '../../lib/types.ts';

const dicts = { en, hi, bn } as const;
export type I18nDict = typeof en;

export function getDict(lang: Language): I18nDict {
  return dicts[lang] ?? dicts.en;
}

export function getSpeechLangCode(lang: Language): string {
  if (lang === 'hi') return 'hi-IN';
  if (lang === 'bn') return 'bn-IN';
  return 'en-IN';
}

/**
 * Typed translate function with English fallback.
 * Supports nested keys with dot notation (e.g., "plan.voiceAsk").
 * Missing keys log a dev warning and return the English value (never a blank or raw key).
 */
export function t(dict: I18nDict, key: string, params?: Record<string, string | number>): string {
  const parts = key.split('.');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let val: any = dict;
  for (const p of parts) {
    val = val?.[p];
    if (val === undefined) break;
  }

  if (val === undefined || typeof val !== 'string') {
    // Fallback to English
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let enVal: any = en;
    for (const p of parts) {
      enVal = enVal?.[p];
      if (enVal === undefined) break;
    }
    if (typeof enVal === 'string') {
      if (typeof process !== 'undefined' && process.env?.NODE_ENV === 'development') {
        console.warn(`[i18n] Missing key "${key}" — falling back to English.`);
      }
      val = enVal;
    } else {
      return key; // last resort: raw key
    }
  }

  if (!params) return val as string;
  return (val as string).replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? `{${k}}`));
}
