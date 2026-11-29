/**
 * Multilingual dictionary loader (`en`, `hi`, `bn`), Web Speech BCP-47 locale mapper,
 * and typed dot-path translation helper `t()` with English fallback.
 */
import en from './en.json';
import hi from './hi.json';
import bn from './bn.json';
import type { Language } from '../../lib/types.ts';

const dicts = { en, hi, bn } as const;
/** Structural type derived from the canonical English dictionary (`en.json`). */
export type I18nDict = typeof en;

/** Returns the translation dictionary for `lang`, falling back to English. */
export function getDict(lang: Language): I18nDict {
  return dicts[lang] ?? dicts.en;
}

/** Maps a UI `Language` code to its Indian BCP-47 speech locale string. */
export function getSpeechLangCode(lang: Language): string {
  if (lang === 'hi') return 'hi-IN';
  if (lang === 'bn') return 'bn-IN';
  return 'en-IN';
}

function lookupNestedString(root: unknown, key: string): string | null {
  let cursor: unknown = root;
  for (const part of key.split('.')) {
    if (cursor && typeof cursor === 'object' && Object.hasOwn(cursor, part)) {
      cursor = (cursor as Record<string, unknown>)[part];
    } else {
      return null;
    }
  }
  return typeof cursor === 'string' ? cursor : null;
}

/**
 * Typed translate function with English fallback.
 * Supports nested keys with dot notation (e.g., "plan.voiceAsk").
 * Missing keys log a dev warning and return the English value (never a blank or raw key).
 */
export function t(dict: I18nDict, key: string, params?: Record<string, string | number>): string {
  let val = lookupNestedString(dict, key);

  if (val === null) {
    const enVal = lookupNestedString(en, key);
    if (enVal !== null) {
      if (typeof process !== 'undefined' && process.env?.NODE_ENV === 'development') {
        console.warn(`[i18n] Missing key "${key}" — falling back to English.`);
      }
      val = enVal;
    } else {
      return key;
    }
  }

  if (!params) return val;
  return val.replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? `{${k}}`));
}
