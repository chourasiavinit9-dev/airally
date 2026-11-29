/**
 * useVoiceChat — custom hook wrapping SpeechRecognition + SpeechSynthesis.
 * No new npm dependencies. Gracefully degrades on Firefox (no recognition API).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getSpeechLangCode } from '../i18n/index.ts';
import type { Language } from '../../lib/types.ts';
import {
  getSpeechRecognitionConstructor,
  type BrowserSpeechRecognitionEventLike,
  type BrowserSpeechRecognitionLike,
} from './browserApis.ts';
import type { VoiceStatus } from './conversationReducer.ts';

/** Public handle returned by `useVoiceChat` for voice capture, TTS playback, and callbacks. */
export interface UseVoiceChatResult {
  startListening: () => void;
  stopListening: () => void;
  speak: (text: string, lang: Language) => void;
  stopSpeaking: () => void;
  voiceStatus: VoiceStatus;
  isMicAvailable: boolean;
  isSynthAvailable: boolean;
  availableVoiceName: string | null;
  onSpeechResult: ((transcript: string, isFinal: boolean) => void) | null;
  setOnSpeechResult: (cb: ((transcript: string, isFinal: boolean) => void) | null) => void;
  onSpeechError: ((code: string) => void) | null;
  setOnSpeechError: (cb: ((code: string) => void) | null) => void;
  onSpeechEnd: (() => void) | null;
  setOnSpeechEnd: (cb: (() => void) | null) => void;
}

function findVoice(lang: Language): SpeechSynthesisVoice | null {
  if (typeof speechSynthesis === 'undefined') return null;
  const langCode = getSpeechLangCode(lang).toLowerCase();
  const prefix = langCode.split('-')[0];
  const voices = speechSynthesis.getVoices();
  return (
    voices.find((v) => v.lang.toLowerCase() === langCode) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(prefix)) ??
    null
  );
}

/**
 * React hook managing SpeechRecognition capture and SpeechSynthesis read-aloud state cleanly,
 * automatically disabling mic controls on browsers without SpeechRecognition.
 */
export function useVoiceChat(lang: Language): UseVoiceChatResult {
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>('idle');
  const [availableVoiceName, setAvailableVoiceName] = useState<string | null>(null);
  const recRef = useRef<BrowserSpeechRecognitionLike | null>(null);

  const onSpeechResultRef = useRef<((transcript: string, isFinal: boolean) => void) | null>(null);
  const onSpeechErrorRef = useRef<((code: string) => void) | null>(null);
  const onSpeechEndRef = useRef<(() => void) | null>(null);

  const isMicAvailable = getSpeechRecognitionConstructor() !== null;
  const isSynthAvailable = typeof speechSynthesis !== 'undefined';

  // Load voices asynchronously
  useEffect(() => {
    if (!isSynthAvailable) return;
    const update = () => {
      const v = findVoice(lang);
      setAvailableVoiceName(v?.name ?? null);
    };
    update();
    speechSynthesis.addEventListener('voiceschanged', update);
    return () => speechSynthesis.removeEventListener('voiceschanged', update);
  }, [lang, isSynthAvailable]);

  const stopListening = useCallback(() => {
    recRef.current?.abort();
    recRef.current = null;
    setVoiceStatus('idle');
  }, []);

  const stopSpeaking = useCallback(() => {
    if (isSynthAvailable) speechSynthesis.cancel();
    setVoiceStatus('idle');
  }, [isSynthAvailable]);

  const startListening = useCallback(() => {
    // Barge-in: if speaking, stop first
    if (voiceStatus === 'speaking') speechSynthesis.cancel();

    const Ctor = getSpeechRecognitionConstructor();
    if (!Ctor) return;

    recRef.current?.abort();
    const rec = new Ctor();
    rec.lang = getSpeechLangCode(lang);
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    rec.onresult = (e: BrowserSpeechRecognitionEventLike) => {
      const startIndex = e.resultIndex ?? 0;
      for (let i = startIndex; i < e.results.length; i++) {
        const result = e.results[i];
        const transcript = result[0]?.transcript ?? '';
        onSpeechResultRef.current?.(transcript, result.isFinal);
      }
    };

    rec.onerror = (e: { error?: string }) => {
      onSpeechErrorRef.current?.(e.error ?? 'error');
      setVoiceStatus('idle');
    };

    rec.onend = () => {
      onSpeechEndRef.current?.();
      setVoiceStatus((prev) => (prev === 'listening' ? 'idle' : prev));
    };

    recRef.current = rec;
    setVoiceStatus('listening');
    try {
      rec.start();
    } catch {
      setVoiceStatus('idle');
    }
  }, [lang, voiceStatus]);

  const speak = useCallback(
    (text: string, speakLang: Language) => {
      if (!isSynthAvailable) return;
      speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = getSpeechLangCode(speakLang);
      utterance.rate = 0.95;

      const voice = findVoice(speakLang);
      if (voice) utterance.voice = voice;

      utterance.onend = () => setVoiceStatus('idle');
      utterance.onerror = () => setVoiceStatus('idle');

      setVoiceStatus('speaking');
      speechSynthesis.speak(utterance);
    },
    [isSynthAvailable],
  );

  return {
    startListening,
    stopListening,
    speak,
    stopSpeaking,
    voiceStatus,
    isMicAvailable,
    isSynthAvailable,
    availableVoiceName,
    onSpeechResult: onSpeechResultRef.current,
    setOnSpeechResult: (cb) => {
      onSpeechResultRef.current = cb;
    },
    onSpeechError: onSpeechErrorRef.current,
    setOnSpeechError: (cb) => {
      onSpeechErrorRef.current = cb;
    },
    onSpeechEnd: onSpeechEndRef.current,
    setOnSpeechEnd: (cb) => {
      onSpeechEndRef.current = cb;
    },
  };
}
