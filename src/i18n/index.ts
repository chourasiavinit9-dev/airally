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
