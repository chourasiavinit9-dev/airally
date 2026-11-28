/**
 * VoiceChatView — a message-style conversation thread shared by typing and voice.
 * Extends the existing Ask / Voice area in DailyPlanView's actions strip.
 * Uses existing design tokens, retro-card, retro-btn classes. No new deps.
 */
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import {
  Copy,
  Mic,
  MicOff,
  RefreshCw,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { I18nDict } from '../i18n/index.ts';
import type { Language } from '../../lib/types.ts';
import type { HouseholdProfile, AirQualitySnapshot, DailyPlanResponse } from '../../lib/types.ts';
import {
  conversationReducer,
  initialConversationState,
  mapSpeechError,
  type ChatMessage,
} from '../lib/conversationReducer.ts';
import { useVoiceChat } from '../lib/useVoiceChat.ts';

interface VoiceChatViewProps {
  profile: HouseholdProfile;
  airQuality: AirQualitySnapshot | null;
  plan: DailyPlanResponse | null;
  dict: I18nDict;
  isOnline?: boolean;
}

function formatTime(d: Date): string {
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function TypingDots() {
  return (
    <span className="inline-flex items-center gap-1" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="w-1.5 h-1.5 rounded-full bg-current opacity-60 animate-bounce"
          style={{ animationDelay: `${i * 0.15}s` }}
        />
      ))}
    </span>
  );
}

function MicStatusRing({ status }: { status: string }) {
  if (status === 'listening')
    return (
      <span className="absolute inset-0 rounded-full border-2 border-sky-400 animate-ping opacity-60 pointer-events-none" />
    );
  if (status === 'speaking')
    return (
      <span className="absolute inset-0 rounded-full border-2 border-violet-400 animate-pulse opacity-60 pointer-events-none" />
    );
  return null;
}

export function VoiceChatView({
  profile,
  airQuality,
  plan,
  dict,
  isOnline = true,
}: VoiceChatViewProps) {
  const lang = profile.language as Language;

  const [state, dispatch] = useReducer(conversationReducer, initialConversationState);
  const [inputText, setInputText] = useState('');
  const [autoSend, setAutoSend] = useState(() => localStorage.getItem('vc-autoSend') !== 'false');
  const [speakReplies, setSpeakReplies] = useState(
    () => localStorage.getItem('vc-speakReplies') === 'true'
  );
  const [voiceConversation, setVoiceConversation] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showScrollBtn, setShowScrollBtn] = useState(false);

  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const userScrolledUp = useRef(false);

  const voice = useVoiceChat(lang);

  // ── Scroll helpers ──────────────────────────────────────────────────────────
  const scrollToBottom = useCallback(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
    setShowScrollBtn(false);
    userScrolledUp.current = false;
  }, []);

  useEffect(() => {
    if (!userScrolledUp.current) scrollToBottom();
    else setShowScrollBtn(true);
  }, [state.messages, scrollToBottom]);

  const handleScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    userScrolledUp.current = !atBottom;
    setShowScrollBtn(!atBottom && state.messages.length > 0);
  };

  // ── API call ────────────────────────────────────────────────────────────────
  const sendMessage = useCallback(
    async (text: string, source: 'text' | 'voice' = 'text') => {
      if (!text.trim()) return;
      dispatch({ type: 'ADD_USER_MESSAGE', payload: { content: text.trim(), source } });
      dispatch({ type: 'SET_STATUS', payload: 'processing' });
      dispatch({ type: 'ADD_ASSISTANT_TYPING' });

      try {
        if (!isOnline) {
          dispatch({
            type: 'RESOLVE_ASSISTANT',
            payload: { content: dict.voice.offlineCached },
          });
          dispatch({ type: 'SET_STATUS', payload: 'idle' });
          return;
        }

        const res = await fetch('/api/assistant', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: text.trim(),
            lang,
            profile,
            airQuality,
            plan,
          }),
        });

        if (res.status === 429) {
          dispatch({
            type: 'RESOLVE_ASSISTANT',
            payload: { content: dict.voice.serverBusy },
          });
          dispatch({ type: 'SET_STATUS', payload: 'idle' });
          return;
        }

        const data = (await res.json()) as { reply?: string; error?: string };
        const reply = data.reply ?? data.error ?? 'Sorry, I could not generate a response.';

        dispatch({ type: 'RESOLVE_ASSISTANT', payload: { content: reply } });
        dispatch({ type: 'SET_STATUS', payload: 'idle' });

        if (speakReplies && voice.isSynthAvailable && voice.availableVoiceName) {
          voice.speak(reply, lang);
          dispatch({ type: 'SET_STATUS', payload: 'speaking' });
        }
      } catch {
        dispatch({ type: 'RESOLVE_ASSISTANT', payload: { content: dict.voice.error } });
        dispatch({ type: 'SET_STATUS', payload: 'idle' });
      }
    },
    [
      isOnline,
      lang,
      profile,
      airQuality,
      plan,
      dict,
      speakReplies,
      voice,
    ]
  );

  // ── Voice events ────────────────────────────────────────────────────────────
  voice.setOnSpeechResult((transcript, isFinal) => {
    if (isFinal) {
      dispatch({ type: 'FINALIZE_INTERIM' });
      if (autoSend) {
        void sendMessage(transcript, 'voice');
      } else {
        setInputText(transcript);
      }
    } else {
      dispatch({ type: 'UPDATE_INTERIM', payload: { content: transcript } });
    }
  });

  voice.setOnSpeechError((code) => {
    const key = mapSpeechError(code) as keyof typeof dict.voice;
    const msg = (dict.voice[key] as string | undefined) ?? dict.voice.error;
    dispatch({ type: 'ADD_SYSTEM_NOTICE', payload: { content: msg } });
    dispatch({ type: 'SET_STATUS', payload: 'idle' });
  });

  voice.setOnSpeechEnd(() => {
    if (voiceConversation && state.status !== 'processing' && state.status !== 'speaking') {
      // Re-open mic after a short pause
      setTimeout(() => voice.startListening(), 600);
    }
  });

  // Sync reducer status from voice hook
  useEffect(() => {
    dispatch({ type: 'SET_STATUS', payload: voice.voiceStatus });
  }, [voice.voiceStatus]);

  // ── Handlers ────────────────────────────────────────────────────────────────
  const handleSend = () => {
    if (!inputText.trim()) return;
    void sendMessage(inputText, 'text');
    setInputText('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleMicClick = () => {
    if (state.status === 'listening') {
      voice.stopListening();
    } else if (state.status === 'speaking') {
      voice.stopSpeaking();
      voice.startListening();
    } else {
      voice.startListening();
    }
  };

  const handleCopy = async (msg: ChatMessage) => {
    await navigator.clipboard.writeText(msg.content);
    setCopiedId(msg.id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleReadAloud = (msg: ChatMessage) => {
    if (state.status === 'speaking') {
      voice.stopSpeaking();
    } else {
      voice.speak(msg.content, lang);
    }
  };

  const handleRetry = (msg: ChatMessage) => {
    // Find the user message just before this assistant message
    const idx = state.messages.findIndex((m) => m.id === msg.id);
    const userMsg = idx > 0 ? state.messages[idx - 1] : null;
    dispatch({ type: 'RETRY_LAST' });
    if (userMsg) void sendMessage(userMsg.content, userMsg.source ?? 'text');
  };

  const toggleAutoSend = () => {
    setAutoSend((v) => {
      localStorage.setItem('vc-autoSend', String(!v));
      return !v;
    });
  };

  const toggleSpeakReplies = () => {
    setSpeakReplies((v) => {
      localStorage.setItem('vc-speakReplies', String(!v));
      return !v;
    });
  };

  const toggleVoiceConversation = () => {
    setVoiceConversation((v) => {
      if (v) voice.stopListening();
      return !v;
    });
  };

  // ── Render ──────────────────────────────────────────────────────────────────
  const micIcon =
    state.status === 'listening' ? (
      <MicOff className="w-4 h-4" />
    ) : (
      <Mic className="w-4 h-4" />
    );

  return (
    <section className="retro-card flex flex-col gap-0 overflow-hidden" aria-label={dict.chat.assistant}>

      {/* ── Settings strip ── */}
      <div className="flex flex-wrap items-center gap-3 px-4 pt-3 pb-2 border-b border-[var(--retro-border)]">
        <label className="flex items-center gap-1.5 text-xs text-[var(--text-muted)] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={autoSend}
            onChange={toggleAutoSend}
            className="w-3.5 h-3.5 accent-sky-500"
          />
          {dict.chat.autoSend}
        </label>
        <label className="flex items-center gap-1.5 text-xs text-[var(--text-muted)] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={speakReplies}
            onChange={toggleSpeakReplies}
            className="w-3.5 h-3.5 accent-violet-500"
          />
          {dict.chat.speakReplies}
        </label>
        <label className="flex items-center gap-1.5 text-xs text-[var(--text-muted)] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={voiceConversation}
            onChange={toggleVoiceConversation}
            disabled={!voice.isMicAvailable}
            className="w-3.5 h-3.5 accent-emerald-500"
          />
          {dict.chat.voiceConversation}
        </label>
      </div>

      {/* ── Message thread ── */}
      <div
        ref={listRef}
        role="log"
        aria-live="polite"
        aria-label={dict.chat.assistant}
        onScroll={handleScroll}
        className="flex-1 min-h-[260px] max-h-[420px] overflow-y-auto px-4 py-3 space-y-3 scroll-smooth"
      >
        {state.messages.length === 0 && (
          <p className="text-center text-xs text-[var(--text-muted)] mt-6 italic">
            {dict.chat.placeholder}
          </p>
        )}

        {state.messages.map((msg) => {
          if (msg.role === 'system') {
            return (
              <div key={msg.id} className="flex justify-center">
                <span className="text-xs text-[var(--text-muted)] bg-[var(--bg-surface)] px-3 py-1 rounded-full border border-[var(--border-hairline)]">
                  {msg.content}
                </span>
              </div>
            );
          }

          const isUser = msg.role === 'user';

          return (
            <div
              key={msg.id}
              className={`flex flex-col gap-1 ${isUser ? 'items-end' : 'items-start'}`}
            >
              {/* Bubble */}
              <div
                aria-label={isUser ? dict.chat.you : dict.chat.assistant}
                className={`group relative max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed shadow-sm
                  ${isUser
                    ? 'bg-sky-700 text-white rounded-br-sm'
                    : 'bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-primary)] rounded-bl-sm'
                  }
                  ${msg.isInterim ? 'opacity-60 italic' : ''}
                `}
              >
                {msg.isTyping ? (
                  <span aria-label={dict.chat.typing}>
                    <TypingDots />
                  </span>
                ) : (
                  <span>{msg.content}</span>
                )}
              </div>

              {/* Meta row */}
              <div className={`flex items-center gap-2 px-1 ${isUser ? 'flex-row-reverse' : ''}`}>
                <span className="text-[10px] text-[var(--text-muted)]">{formatTime(msg.time)}</span>
                {msg.source === 'voice' && (
                  <Mic className="w-3 h-3 text-[var(--text-muted)]" aria-label="voice" />
                )}

                {/* Assistant controls */}
                {!isUser && !msg.isTyping && msg.content && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleReadAloud(msg)}
                      disabled={!voice.isSynthAvailable || !voice.availableVoiceName}
                      title={
                        !voice.isSynthAvailable || !voice.availableVoiceName
                          ? dict.chat.noVoiceForLang.replace('{lang}', lang === 'hi' ? 'Hindi' : lang === 'bn' ? 'Bengali' : 'English')
                          : state.status === 'speaking' ? dict.chat.stopReading : dict.chat.readAloud
                      }
                      aria-label={state.status === 'speaking' ? dict.chat.stopReading : dict.chat.readAloud}
                      className="min-w-[28px] min-h-[28px] flex items-center justify-center rounded-md hover:bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                    >
                      {state.status === 'speaking' ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleCopy(msg)}
                      aria-label={dict.chat.copy}
                      className="min-w-[28px] min-h-[28px] flex items-center justify-center rounded-md hover:bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    {copiedId === msg.id && (
                      <span className="text-[10px] text-emerald-600">{dict.chat.copied}</span>
                    )}

                    <button
                      type="button"
                      onClick={() => handleRetry(msg)}
                      aria-label={dict.chat.retry}
                      className="min-w-[28px] min-h-[28px] flex items-center justify-center rounded-md hover:bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* ── Scroll-to-bottom button ── */}
      {showScrollBtn && (
        <div className="flex justify-center pb-1">
          <button
            type="button"
            onClick={scrollToBottom}
            className="text-xs px-3 py-1 rounded-full bg-sky-700 text-white shadow hover:bg-sky-600 transition-colors"
          >
            {dict.chat.newMessage}
          </button>
        </div>
      )}

      {/* ── Voice unavailable notice ── */}
      {!voice.isMicAvailable && (
        <p className="px-4 pb-2 text-xs text-[var(--text-muted)] italic">
          {dict.chat.noVoiceInput}
        </p>
      )}

      {/* ── Input row ── */}
      <div className="flex items-end gap-2 px-4 pb-4 pt-2 border-t border-[var(--retro-border)]">
        {/* Mic button */}
        {voice.isMicAvailable && (
          <div className="relative shrink-0">
            <MicStatusRing status={state.status} />
            <button
              type="button"
              onClick={handleMicClick}
              aria-label={
                state.status === 'listening' ? dict.voice.listening : dict.chat.voiceConversation
              }
              disabled={state.status === 'processing'}
              className={`relative z-10 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full border text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer
                ${state.status === 'listening'
                  ? 'bg-sky-700 border-sky-500 text-white'
                  : state.status === 'speaking'
                    ? 'bg-violet-700 border-violet-500 text-white'
                    : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-sky-500'
                }`}
            >
              {micIcon}
            </button>
          </div>
        )}

        {/* Text input */}
        <textarea
          ref={inputRef}
          rows={1}
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={dict.chat.placeholder}
          aria-label={dict.chat.placeholder}
          className="flex-1 min-h-[44px] max-h-[120px] resize-none rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] px-3 py-2.5 text-sm placeholder:text-[var(--text-muted)] focus:outline-none focus:border-sky-500 transition-colors leading-snug"
        />

        {/* Send button */}
        <button
          type="button"
          onClick={handleSend}
          disabled={!inputText.trim() || state.status === 'processing'}
          aria-label={dict.chat.send}
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-sky-700 hover:bg-sky-600 text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
        >
          <Send className="w-4 h-4" />
        </button>
      </div>
    </section>
  );
}
