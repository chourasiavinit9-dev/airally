/**
 * Small typed runtime guards for non-standard / browser-prefixed DOM APIs,
 * localStorage safe writes, clipboard fallback, and schema-validated client fetches.
 */
import type { z } from 'zod';

/** Structural subset of Web SpeechRecognition event payload used by `useVoiceChat`. */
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

/** Minimal typed surface of browser `SpeechRecognition` / `webkitSpeechRecognition`. */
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

/** Constructible type signature for the browser's SpeechRecognition constructor. */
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

/**
 * Copies plain text using the async Clipboard API when available, falling back
 * to a temporary off-screen textarea and `document.execCommand('copy')` on older browsers.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy selection-based copy
    }
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand('copy');
  document.body.removeChild(textarea);
  return copied;
}

/** Writes JSON to `localStorage`, returning `false` cleanly if storage quota/sandbox forbids writes. */
export function writeStorageJson(key: string, value: unknown): boolean {
  if (typeof window === 'undefined') return false;
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/**
 * Fetches a JSON endpoint and validates it against a Zod schema.
 * Returns `null` on network errors, non-OK HTTP responses, or schema mismatch.
 */
export async function fetchValidatedJson<T>(url: string, schema: z.ZodType<T>): Promise<T | null> {
  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const raw: unknown = await resp.json();
    const parsed = schema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
