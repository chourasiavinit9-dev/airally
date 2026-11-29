/**
 * useVoiceChat — custom hook wrapping SpeechRecognition + SpeechSynthesis.
 * No new npm dependencies. Gracefully degrades on Firefox (no recognition API).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getSpeechLangCode } from '../i18n/index.ts';
import type { Language } from '../../lib/types.ts';
import type { VoiceStatus } from './conversationReducer.ts';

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

interface BrowserSpeechRecognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechRecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

interface SpeechRecognitionEvent {
  resultIndex: number;
  results: SpeechRecognitionResultList;
}

interface SpeechRecognitionResultList {
  length: number;
  item(index: number): SpeechRecognitionResult;
  [index: number]: SpeechRecognitionResult;
}

interface SpeechRecognitionResult {
  isFinal: boolean;
  length: number;
  item(index: number): SpeechRecognitionAlternative;
  [index: number]: SpeechRecognitionAlternative;
}

interface SpeechRecognitionAlternative {
  transcript: string;
  confidence: number;
}

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, unknown>;
  const Ctor =
    (w['SpeechRecognition'] as new () => BrowserSpeechRecognition) ??
    (w['webkitSpeechRecognition'] as new () => BrowserSpeechRecognition) ??
    null;
  return Ctor;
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

export function useVoiceChat(lang: Language): UseVoiceChatResult {
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>('idle');
  const [availableVoiceName, setAvailableVoiceName] = useState<string | null>(null);
  const recRef = useRef<BrowserSpeechRecognition | null>(null);

  const onSpeechResultRef = useRef<((transcript: string, isFinal: boolean) => void) | null>(null);
  const onSpeechErrorRef = useRef<((code: string) => void) | null>(null);
  const onSpeechEndRef = useRef<(() => void) | null>(null);

  const isMicAvailable = getSpeechRecognitionCtor() !== null;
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

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    recRef.current?.abort();
    const rec = new Ctor();
    rec.lang = getSpeechLangCode(lang);
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    rec.onresult = (e: SpeechRecognitionEvent) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const result = e.results[i];
        const transcript = result[0]?.transcript ?? '';
        onSpeechResultRef.current?.(transcript, result.isFinal);
      }
    };

    rec.onerror = (e: { error: string }) => {
      onSpeechErrorRef.current?.(e.error);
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
