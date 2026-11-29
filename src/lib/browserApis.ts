/**
 * Small typed runtime guards for non-standard / browser-prefixed DOM APIs
 * (Web Speech API, iOS PWA standalone flag) so view components avoid scattered `as unknown as` casts.
 */

export interface BrowserSpeechRecognitionEventLike {
  resultIndex?: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [altIndex: number]: { transcript: string } | undefined;
    };
  };
}

export interface BrowserSpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((ev: BrowserSpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

export type SpeechRecognitionCtor = new () => BrowserSpeechRecognitionLike;

/** Reads Web SpeechRecognition constructor safely from `window` (or prefixed `webkitSpeechRecognition`). */
export function getSpeechRecognitionConstructor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const winRecord = window as unknown as Record<string, unknown>;
  const candidate = winRecord.SpeechRecognition ?? winRecord.webkitSpeechRecognition;
  return typeof candidate === 'function' ? (candidate as SpeechRecognitionCtor) : null;
}

/** Checks iOS Safari `navigator.standalone` cleanly without unsafe casts across components. */
export function isIosStandaloneNavigator(): boolean {
  if (typeof window === 'undefined') return false;
  return (window.navigator as unknown as { standalone?: boolean }).standalone === true;
}
