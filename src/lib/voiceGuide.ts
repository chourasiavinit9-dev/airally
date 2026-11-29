/**
 * Pure Web Speech API voice availability checker returning EN/HI/BN text fallbacks cleanly.
 */
import type { Language } from '../../lib/types.ts';
import { getSpeechLangCode } from '../i18n/index.ts';

/** Outcome describing whether a matching browser SpeechSynthesis voice exists. */
export interface VoiceAvailabilityResult {
  supported: boolean;
  langCode: string;
  matchedVoiceName: string | null;
  fallbackMessage: string | null;
}

/** Minimal `SpeechSynthesisVoice` subset required for matching and unit tests. */
export interface MinimalSpeechVoice {
  lang: string;
  name: string;
}

const LANG_LABEL: Record<Language, string> = {
  en: 'English',
  hi: 'Hindi (हिन्दी)',
  bn: 'Bengali (বাংলা)',
};

/**
 * Pure voice detection check for Web Speech API (speechSynthesis).
 * Detects whether an installed voice matches the selected language; if not,
 * returns a clear text-fallback message and NEVER auto-plays audio.
 */
export function detectVoiceAvailability(
  language: Language,
  availableVoices: MinimalSpeechVoice[] | null,
  speechApiAvailable = true,
): VoiceAvailabilityResult {
  const langCode = getSpeechLangCode(language);
  const langPrefix = langCode.split('-')[0].toLowerCase();

  if (!speechApiAvailable) {
    return {
      supported: false,
      langCode,
      matchedVoiceName: null,
      fallbackMessage: `Read-aloud audio is not supported in this browser. Showing the ${LANG_LABEL[language]} text plan instead.`,
    };
  }

  const voices = availableVoices ?? [];
  const exact = voices.find((v) => v.lang.toLowerCase() === langCode.toLowerCase());
  const prefix = voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));
  const matched = exact ?? prefix ?? null;

  if (!matched) {
    return {
      supported: false,
      langCode,
      matchedVoiceName: null,
      fallbackMessage: `No ${LANG_LABEL[language]} (${langCode}) speech voice is installed on this device. Falling back to the on-screen text plan.`,
    };
  }

  return {
    supported: true,
    langCode,
    matchedVoiceName: matched.name,
    fallbackMessage: null,
  };
}
