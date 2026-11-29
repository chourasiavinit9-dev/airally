/**
 * VoiceChatView ("Ask") — message-style conversational assistant backed by /api/assistant
 * with offline guidance fallback, profile-adapted suggestions, collapsible "Why I recommend this",
 * per-answer LIVE/DEMO badge, Web Speech API mic (hidden when unsupported), and Read aloud.
 * All conversation messages stay strictly in React memory.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Info,
  Mic,
  MicOff,
  Radio,
  RefreshCw,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { I18nDict } from '../i18n/index.ts';
import { copyTextToClipboard } from '../lib/browserApis.ts';
import type {
  AirQualitySnapshot,
  AssistantResponsePayload,
  DailyPlanResponse,
  HouseholdProfile,
  Language,
} from '../../lib/types.client.ts';

type AssistantClientPayload = Partial<AssistantResponsePayload> & { error?: string };

function parseAssistantClientResponse(raw: unknown): AssistantClientPayload {
  if (typeof raw !== 'object' || raw === null) return {};
  const obj = raw as Record<string, unknown>;
  return {
    answer: typeof obj.answer === 'string' ? obj.answer : undefined,
    reply: typeof obj.reply === 'string' ? obj.reply : undefined,
    why: Array.isArray(obj.why) ? (obj.why as AssistantResponsePayload['why']) : undefined,
    sources: Array.isArray(obj.sources)
      ? (obj.sources as AssistantResponsePayload['sources'])
      : undefined,
    mode: obj.mode === 'llm' || obj.mode === 'retrieval' ? obj.mode : undefined,
    isLive: typeof obj.isLive === 'boolean' ? obj.isLive : undefined,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : undefined,
    disclaimer: typeof obj.disclaimer === 'string' ? obj.disclaimer : undefined,
    error: typeof obj.error === 'string' ? obj.error : undefined,
  };
}
import {
  conversationReducer,
  initialConversationState,
  mapSpeechError,
  type ChatMessage,
} from '../lib/conversationReducer.ts';
import { readOfflineCache } from '../lib/offlineCache.ts';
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

function buildProfileSuggestions(profile: HouseholdProfile, lang: Language): string[] {
  const hasChild = profile.members.some((m) => m.ageGroup === 'child' || m.ageGroup === 'infant');
  const hasAsthmaOrSenior = profile.members.some(
    (m) => m.ageGroup === 'senior' || m.conditions.some((c) => c !== 'none'),
  );
  const solidFuel = profile.cookingFuel === 'biomass' || profile.cookingFuel === 'kerosene';

  if (lang === 'hi') {
    return [
      `${profile.city} में आज बाहर जाने का सबसे सुरक्षित समय क्या है?`,
      hasChild ? 'स्कूल और बच्चों के खेलने के लिए आज क्या सावधानी रखें?' : 'क्या आज N95 मास्क पहनना ज़रूरी है?',
      solidFuel
        ? 'रसोई का धुआँ कम करने का आसान तरीका क्या है?'
        : 'कमरे के अंदर हवा साफ़ रखने के ₹0 उपाय क्या हैं?',
      hasAsthmaOrSenior
        ? 'अस्थमा या बुज़ुर्गों के लिए कमरा कैसे सुरक्षित करें?'
        : 'WHO के अनुसार PM2.5 की सुरक्षित सीमा क्या है?',
    ];
  }

  if (lang === 'bn') {
    return [
      `${profile.city}-এ আজ বাইরে যাওয়ার সবচেয়ে নিরাপদ সময় কখন?`,
      hasChild ? 'স্কুল ও শিশুদের বাইরে খেলার জন্য আজ কী নিয়ম মানবো?' : 'আজ কি N95 মাস্ক পরা জরুরি?',
      solidFuel
        ? 'রান্নার ধোঁয়া ঘরের বাইরে রাখার সহজ উপায় কী?'
        : 'খরচ ছাড়াই ঘরের বাতাস পরিষ্কার রাখার উপায় কী?',
      hasAsthmaOrSenior
        ? 'অ্যাজমা বা বয়স্কদের জন্য ঘর কীভাবে সুরক্ষিত রাখবো?'
        : 'WHO অনুযায়ী PM2.5-এর নিরাপদ সীমা কত?',
    ];
  }

  return [
    `When is the cleanest outdoor window in ${profile.city} today?`,
    hasChild
      ? 'Is outdoor school play safe for children today?'
      : 'Should we wear N95 masks outdoors today?',
    solidFuel
      ? 'How can we reduce indoor cooking smoke today?'
      : 'What free steps cut indoor PM2.5 right now?',
    hasAsthmaOrSenior
      ? 'How do we protect asthma/senior members tonight?'
      : 'What is the WHO 24-hour PM2.5 guideline?',
  ];
}

function buildOfflineGuidanceAnswer(question: string, dict: I18nDict) {
  const cached = readOfflineCache();
  const entries = cached?.guidance?.entries ?? [];
  const qWords = question
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  const scored = entries
    .map((e) => {
      const hay = `${e.title} ${e.summary} ${e.topic}`.toLowerCase();
      const hits = qWords.reduce((sum, w) => sum + (hay.includes(w) ? 1 : 0), 0);
      return { e, hits };
    })
    .sort((a, b) => b.hits - a.hits);

  const best =
    (scored[0]?.hits ?? 0) > 0 ? scored.slice(0, 2).map((s) => s.e) : entries.slice(0, 2);
  const answerText =
    best.length > 0
      ? `${dict.voice.offlineCached} ${best.map((g) => `${g.title}: ${g.summary}`).join(' ')}`
      : dict.voice.offlineCached;

  return {
    answer: answerText,
    why: [
      { kind: 'rule', ref: dict.chat.offlineBanner },
      ...best.map((g) => ({ kind: 'guidance', ref: g.source })),
    ],
    sources: best.map((g) => ({
      id: g.id,
      name: g.source,
      url: g.url,
      verified: g.verified,
    })),
    mode: 'retrieval' as const,
    isLive: false,
    disclaimer: cached?.guidance?.disclaimer ?? dict.footer.notMedical,
  };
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

/** Renders the Voice & Text Assistant view backed by `/api/assistant` with offline guidance fallback. */
export function VoiceChatView({ profile, airQuality, dict, isOnline = true }: VoiceChatViewProps) {
  const lang = profile.language;
  const [state, dispatch] = useReducer(conversationReducer, initialConversationState);
  const [inputText, setInputText] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [openWhyIds, setOpenWhyIds] = useState<Record<string, boolean>>({});
  const [showScrollBtn, setShowScrollBtn] = useState(false);

  const listRef = useRef<HTMLDivElement>(null);
  const userScrolledUp = useRef(false);
  const voice = useVoiceChat(lang);

  const suggestions = useMemo(() => buildProfileSuggestions(profile, lang), [profile, lang]);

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

  const sendMessage = useCallback(
    async (rawText: string, source: 'text' | 'voice' = 'text') => {
      const text = rawText.trim().slice(0, 500);
      if (!text) return;

      const historySnapshot = state.messages
        .filter(
          (m): m is ChatMessage & { role: 'user' | 'assistant' } =>
            (m.role === 'user' || m.role === 'assistant') &&
            !m.isInterim &&
            !m.isTyping &&
            !m.meta?.isError &&
            Boolean(m.content.trim()),
        )
        .slice(-6)
        .map((m) => ({ role: m.role, content: m.content.trim().slice(0, 1800) }));

      dispatch({ type: 'ADD_USER_MESSAGE', payload: { content: text, source } });
      dispatch({ type: 'SET_STATUS', payload: 'processing' });
      dispatch({ type: 'ADD_ASSISTANT_TYPING' });

      if (!isOnline) {
        const offline = buildOfflineGuidanceAnswer(text, dict);
        dispatch({
          type: 'RESOLVE_ASSISTANT',
          payload: { content: offline.answer, meta: offline },
        });
        dispatch({ type: 'SET_STATUS', payload: 'idle' });
        return;
      }

      try {
        const res = await fetch('/api/assistant', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: text,
            history: historySnapshot,
            profile,
            lang,
            lat: profile.lat,
            lng: profile.lng,
            forceDemo: Boolean(airQuality?.demoMode),
          }),
        });

        if (res.status === 429) {
          dispatch({
            type: 'RESOLVE_ASSISTANT',
            payload: {
              content: dict.voice.serverBusy,
              meta: {
                isError: true,
                isLive: !airQuality?.demoMode,
                disclaimer: dict.footer.notMedical,
              },
            },
          });
          dispatch({ type: 'SET_STATUS', payload: 'idle' });
          return;
        }

        const rawJson: unknown = await res.json();
        const data = parseAssistantClientResponse(rawJson);

        if (!res.ok) {
          dispatch({
            type: 'RESOLVE_ASSISTANT',
            payload: {
              content: data.error || dict.voice.error,
              meta: {
                isError: true,
                isLive: !airQuality?.demoMode,
                disclaimer: dict.footer.notMedical,
              },
            },
          });
          dispatch({ type: 'SET_STATUS', payload: 'idle' });
          return;
        }

        const answer = data.answer ?? data.reply ?? dict.voice.error;
        dispatch({
          type: 'RESOLVE_ASSISTANT',
          payload: {
            content: answer,
            meta: {
              why: data.why,
              sources: data.sources,
              mode: data.mode,
              isLive: data.isLive ?? !airQuality?.demoMode,
              updatedAt: data.updatedAt,
              disclaimer: data.disclaimer ?? dict.footer.notMedical,
            },
          },
        });
        dispatch({ type: 'SET_STATUS', payload: 'idle' });
      } catch {
        dispatch({
          type: 'RESOLVE_ASSISTANT',
          payload: {
            content: dict.voice.error,
            meta: {
              isError: true,
              isLive: !airQuality?.demoMode,
              disclaimer: dict.footer.notMedical,
            },
          },
        });
        dispatch({ type: 'SET_STATUS', payload: 'idle' });
      }
    },
    [state.messages, isOnline, profile, lang, airQuality, dict],
  );

  // Register speech callbacks (permission prompt happens only on mic button click)
  voice.setOnSpeechResult((transcript, isFinal) => {
    if (isFinal) {
      dispatch({ type: 'FINALIZE_INTERIM' });
      void sendMessage(transcript, 'voice');
    } else {
      dispatch({ type: 'UPDATE_INTERIM', payload: { content: transcript } });
    }
  });

  voice.setOnSpeechError((code) => {
    const key = mapSpeechError(code);
    const msg = dict.voice[key];
    dispatch({ type: 'ADD_SYSTEM_NOTICE', payload: { content: msg } });
    dispatch({ type: 'SET_STATUS', payload: 'idle' });
  });

  useEffect(() => {
    dispatch({ type: 'SET_STATUS', payload: voice.voiceStatus });
  }, [voice.voiceStatus]);

  const handleSend = () => {
    if (!inputText.trim() || state.status === 'processing') return;
    const msg = inputText;
    setInputText('');
    void sendMessage(msg, 'text');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleMicClick = () => {
    if (state.status === 'listening') voice.stopListening();
    else if (state.status === 'speaking') {
      voice.stopSpeaking();
      voice.startListening();
    } else {
      voice.startListening();
    }
  };

  const handleRetry = (msg: ChatMessage) => {
    const idx = state.messages.findIndex((m) => m.id === msg.id);
    const userMsg = idx > 0 ? state.messages[idx - 1] : null;
    dispatch({ type: 'RETRY_LAST' });
    if (userMsg) void sendMessage(userMsg.content, userMsg.source ?? 'text');
  };

  const handleCopy = async (msg: ChatMessage) => {
    const ok = await copyTextToClipboard(msg.content);
    if (ok) {
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId(null), 1600);
    }
  };

  const toggleWhy = (id: string) => {
    setOpenWhyIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <section className="retro-card flex flex-col overflow-hidden" aria-label={dict.chat.assistant}>
      {/* Header strip + Medical notice */}
      <div className="px-4 py-3 border-b-[1.5px] border-[var(--retro-border)] flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-surface)]">
        <div className="space-y-0.5">
          <h1 className="text-base font-extrabold text-[var(--text-primary)]">
            {dict.nav.ask} · {dict.appName}
          </h1>
          <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
            <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{dict.footer.notMedical}</span>
          </p>
        </div>
        {!isOnline && (
          <span
            data-testid="ask-offline-notice"
            className="text-[11px] px-2.5 py-1 rounded-md border border-amber-700/40 bg-amber-500/12 text-amber-900 dark:text-amber-300 font-semibold"
          >
            {dict.chat.offlineBanner}
          </span>
        )}
      </div>

      {/* 4 Profile-adapted suggestion chips */}
      <div
        className="px-4 py-2.5 border-b border-[var(--border-hairline)] flex flex-wrap gap-2 bg-[var(--bg-panel)]"
        role="group"
        aria-label={dict.chat.suggestionsLabel}
      >
        {suggestions.map((q) => (
          <button
            key={q}
            type="button"
            disabled={state.status === 'processing'}
            onClick={() => void sendMessage(q, 'text')}
            className="min-h-[36px] px-3 py-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--accent-sky)] text-xs font-medium text-[var(--text-primary)] transition-colors cursor-pointer text-left disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Conversation thread (role="log", aria-live="polite") */}
      <div
        ref={listRef}
        role="log"
        aria-live="polite"
        aria-label={dict.chat.assistant}
        onScroll={handleScroll}
        className="flex-1 min-h-[300px] max-h-[460px] overflow-y-auto px-4 py-4 space-y-4"
      >
        {state.messages.length === 0 && (
          <p className="text-center text-xs text-[var(--text-muted)] py-8">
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
          const meta = msg.meta;
          const whyOpen = Boolean(openWhyIds[msg.id]);
          const hasWhyOrSources = Boolean(
            !isUser &&
            !msg.isTyping &&
            ((meta?.why && meta.why.length > 0) || (meta?.sources && meta.sources.length > 0)),
          );

          return (
            <div
              key={msg.id}
              className={`flex flex-col gap-1.5 ${isUser ? 'items-end' : 'items-start'}`}
            >
              {/* Per-answer LIVE / DEMO + mode badge */}
              {!isUser && !msg.isTyping && (
                <div className="flex flex-wrap items-center gap-1.5 px-1">
                  <span
                    data-testid="assistant-live-demo-badge"
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-mono-tabular font-bold text-[10px] ${
                      meta?.isLive === false
                        ? 'bg-amber-500/15 border-amber-700/50 text-amber-900 dark:text-amber-300'
                        : 'bg-emerald-500/15 border-emerald-700/50 text-emerald-900 dark:text-emerald-300'
                    }`}
                  >
                    {meta?.isLive === false ? (
                      <AlertTriangle className="w-2.5 h-2.5" aria-hidden="true" />
                    ) : (
                      <Radio className="w-2.5 h-2.5" aria-hidden="true" />
                    )}
                    {meta?.isLive === false ? dict.badges.demo : dict.badges.live}
                  </span>

                  {meta?.mode && (
                    <span className="text-[10px] px-2 py-0.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] font-semibold">
                      {meta.mode === 'llm' ? dict.chat.modeLlm : dict.chat.modeRetrieval}
                    </span>
                  )}
                </div>
              )}

              {/* Message bubble */}
              <div
                aria-label={isUser ? dict.chat.you : dict.chat.assistant}
                className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed shadow-sm ${
                  isUser
                    ? 'bg-sky-700 text-white rounded-br-sm'
                    : meta?.isError
                      ? 'bg-red-500/10 border border-red-600/40 text-[var(--text-primary)] rounded-bl-sm'
                      : 'bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-primary)] rounded-bl-sm'
                } ${msg.isInterim ? 'opacity-65 italic' : ''}`}
              >
                {msg.isTyping ? (
                  <span aria-label={dict.chat.typing}>
                    <TypingDots />
                  </span>
                ) : (
                  <span>{msg.content}</span>
                )}
              </div>

              {/* Collapsible "Why I recommend this" + guidance sources */}
              {hasWhyOrSources && (
                <div className="max-w-[85%] w-full pl-1">
                  <button
                    type="button"
                    data-testid="why-toggle"
                    aria-expanded={whyOpen}
                    onClick={() => toggleWhy(msg.id)}
                    className="min-h-[36px] px-2.5 py-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>{dict.chat.whyRecommend}</span>
                    {whyOpen ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {whyOpen && (
                    <div
                      data-testid="why-panel"
                      className="mt-2 p-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] text-xs space-y-2"
                    >
                      {meta?.why && meta.why.length > 0 && (
                        <ul className="space-y-1 list-disc pl-4 text-[var(--text-secondary)]">
                          {meta.why.map((w, i) => (
                            <li key={`${w.kind}-${i}`}>
                              <strong className="uppercase text-[10px] text-[var(--text-primary)]">
                                {w.kind}:
                              </strong>{' '}
                              {w.ref}
                            </li>
                          ))}
                        </ul>
                      )}

                      {meta?.sources && meta.sources.length > 0 && (
                        <div className="pt-2 border-t border-[var(--border-hairline)] space-y-1">
                          <div className="font-bold text-[11px] text-[var(--text-primary)]">
                            {dict.chat.sources}
                          </div>
                          {meta.sources.map((src) => (
                            <div key={src.id} className="flex flex-wrap items-center gap-2">
                              <a
                                href={src.url}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[var(--accent-sky)] hover:underline inline-flex items-center gap-1 font-medium"
                              >
                                <span>{src.name}</span>
                                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              </a>
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded border ${
                                  src.verified
                                    ? 'border-emerald-700/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                                    : 'border-amber-700/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                                }`}
                              >
                                {src.verified ? dict.chat.verified : dict.chat.unverified}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Actions row */}
              <div className={`flex items-center gap-2 px-1 ${isUser ? 'flex-row-reverse' : ''}`}>
                <span className="text-[10px] text-[var(--text-muted)]">{formatTime(msg.time)}</span>
                {msg.source === 'voice' && (
                  <Mic className="w-3 h-3 text-[var(--text-muted)]" aria-label="voice" />
                )}
                {!isUser && !msg.isTyping && msg.content && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        state.status === 'speaking'
                          ? voice.stopSpeaking()
                          : voice.speak(msg.content, lang)
                      }
                      disabled={!voice.isSynthAvailable || !voice.availableVoiceName}
                      title={
                        !voice.isSynthAvailable || !voice.availableVoiceName
                          ? dict.chat.noVoiceForLang.replace(
                              '{lang}',
                              lang === 'hi' ? 'Hindi' : lang === 'bn' ? 'Bengali' : 'English',
                            )
                          : state.status === 'speaking'
                            ? dict.chat.stopReading
                            : dict.chat.readAloud
                      }
                      aria-label={
                        state.status === 'speaking' ? dict.chat.stopReading : dict.chat.readAloud
                      }
                      className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-md hover:bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {state.status === 'speaking' ? (
                        <VolumeX className="w-3.5 h-3.5" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleCopy(msg)}
                      aria-label={dict.chat.copy}
                      className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-md hover:bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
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
                      className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-md hover:bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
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

      {showScrollBtn && (
        <div className="flex justify-center pb-2">
          <button
            type="button"
            onClick={scrollToBottom}
            className="text-xs px-3 py-1 rounded-full bg-sky-700 text-white shadow hover:bg-sky-600 cursor-pointer"
          >
            {dict.chat.newMessage}
          </button>
        </div>
      )}

      {!voice.isMicAvailable && (
        <p
          data-testid="mic-unsupported-note"
          className="px-4 pb-2 text-xs text-[var(--text-muted)] italic"
        >
          {dict.chat.noVoiceInput}
        </p>
      )}

      {/* Labelled input row */}
      <div className="flex items-end gap-2 px-4 py-3 border-t-[1.5px] border-[var(--retro-border)] bg-[var(--bg-surface)]">
        {voice.isMicAvailable && (
          <button
            type="button"
            data-testid="assistant-mic-btn"
            onClick={handleMicClick}
            disabled={state.status === 'processing'}
            aria-label={state.status === 'listening' ? dict.voice.listening : dict.plan.voiceAsk}
            className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full border transition-colors cursor-pointer shrink-0 ${
              state.status === 'listening'
                ? 'bg-sky-700 border-sky-500 text-white'
                : 'bg-[var(--bg-panel)] border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--accent-sky)]'
            }`}
          >
            {state.status === 'listening' ? (
              <MicOff className="w-4 h-4" />
            ) : (
              <Mic className="w-4 h-4" />
            )}
          </button>
        )}

        <label htmlFor="airally-ask-input" className="sr-only">
          {dict.chat.placeholder}
        </label>
        <textarea
          id="airally-ask-input"
          rows={1}
          maxLength={500}
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={dict.chat.placeholder}
          aria-label={dict.chat.placeholder}
          className="flex-1 min-h-[44px] max-h-[120px] resize-none rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] text-[var(--text-primary)] px-3 py-2.5 text-sm placeholder:text-[var(--text-muted)] focus:outline-none focus:border-sky-500"
        />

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
