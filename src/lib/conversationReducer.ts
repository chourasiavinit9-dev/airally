/**
 * Pure reducer for the voice/text chat thread.
 * No browser APIs — safe to test in Node. Chat stays in memory only.
 */

export type MessageRole = 'user' | 'assistant' | 'system';
export type VoiceStatus = 'idle' | 'listening' | 'processing' | 'speaking';

export interface AssistantWhyEntry {
  kind: 'data' | 'rule' | 'guidance' | 'hack' | string;
  ref: string;
}

export interface AssistantSourceEntry {
  id: string;
  name: string;
  url: string;
  verified: boolean;
}

export interface AssistantMetaPayload {
  why?: AssistantWhyEntry[];
  sources?: AssistantSourceEntry[];
  mode?: 'llm' | 'retrieval';
  isLive?: boolean;
  updatedAt?: string;
  disclaimer?: string;
  isError?: boolean;
}

export interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;
  time: Date;
  source?: 'voice' | 'text';
  isInterim?: boolean;
  isTyping?: boolean;
  meta?: AssistantMetaPayload;
}

export interface ConversationState {
  messages: ChatMessage[];
  status: VoiceStatus;
  error: string | null;
}

export type ConversationAction =
  | { type: 'ADD_USER_MESSAGE'; payload: { content: string; source?: 'voice' | 'text' } }
  | { type: 'UPDATE_INTERIM'; payload: { content: string } }
  | { type: 'FINALIZE_INTERIM' }
  | { type: 'ADD_ASSISTANT_TYPING' }
  | { type: 'RESOLVE_ASSISTANT'; payload: { content: string; meta?: AssistantMetaPayload } }
  | { type: 'ADD_SYSTEM_NOTICE'; payload: { content: string } }
  | { type: 'SET_STATUS'; payload: VoiceStatus }
  | { type: 'SET_ERROR'; payload: string | null }
  | { type: 'RETRY_LAST' }
  | { type: 'CLEAR_ERROR' };

const INTERIM_ID = '__interim__';
const TYPING_ID = '__typing__';

function makeId(): string {
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export const initialConversationState: ConversationState = {
  messages: [],
  status: 'idle',
  error: null,
};

export function conversationReducer(
  state: ConversationState,
  action: ConversationAction,
): ConversationState {
  switch (action.type) {
    case 'ADD_USER_MESSAGE': {
      const msgs = state.messages.filter((m) => m.id !== INTERIM_ID);
      return {
        ...state,
        messages: [
          ...msgs,
          {
            id: makeId(),
            role: 'user',
            content: action.payload.content,
            time: new Date(),
            source: action.payload.source,
          },
        ],
        error: null,
      };
    }

    case 'UPDATE_INTERIM': {
      const existing = state.messages.find((m) => m.id === INTERIM_ID);
      if (existing) {
        return {
          ...state,
          messages: state.messages.map((m) =>
            m.id === INTERIM_ID ? { ...m, content: action.payload.content } : m,
          ),
        };
      }
      return {
        ...state,
        messages: [
          ...state.messages,
          {
            id: INTERIM_ID,
            role: 'user',
            content: action.payload.content,
            time: new Date(),
            source: 'voice',
            isInterim: true,
          },
        ],
      };
    }

    case 'FINALIZE_INTERIM': {
      return {
        ...state,
        messages: state.messages.map((m) =>
          m.id === INTERIM_ID ? { ...m, id: makeId(), isInterim: false } : m,
        ),
      };
    }

    case 'ADD_ASSISTANT_TYPING': {
      const alreadyTyping = state.messages.some((m) => m.id === TYPING_ID);
      if (alreadyTyping) return state;
      return {
        ...state,
        messages: [
          ...state.messages,
          {
            id: TYPING_ID,
            role: 'assistant',
            content: '',
            time: new Date(),
            isTyping: true,
          },
        ],
      };
    }

    case 'RESOLVE_ASSISTANT': {
      const withoutTyping = state.messages.filter((m) => m.id !== TYPING_ID);
      return {
        ...state,
        messages: [
          ...withoutTyping,
          {
            id: makeId(),
            role: 'assistant',
            content: action.payload.content,
            time: new Date(),
            meta: action.payload.meta,
          },
        ],
      };
    }

    case 'ADD_SYSTEM_NOTICE': {
      return {
        ...state,
        messages: [
          ...state.messages,
          {
            id: makeId(),
            role: 'system',
            content: action.payload.content,
            time: new Date(),
          },
        ],
      };
    }

    case 'SET_STATUS':
      return { ...state, status: action.payload };

    case 'SET_ERROR':
      return { ...state, error: action.payload };

    case 'RETRY_LAST': {
      const cleaned = state.messages.filter((m) => !m.isTyping);
      return { ...state, messages: cleaned, error: null };
    }

    case 'CLEAR_ERROR':
      return { ...state, error: null };

    default:
      return state;
  }
}

export type VoiceErrorKey =
  | 'permissionDenied'
  | 'noSpeechError'
  | 'networkError'
  | 'langNotSupported'
  | 'aborted'
  | 'audioCaptureError'
  | 'error';

/** Map SpeechRecognition error codes to dict.voice keys. */
export function mapSpeechError(code: string): VoiceErrorKey {
  switch (code) {
    case 'not-allowed':
    case 'permission-denied':
      return 'permissionDenied';
    case 'no-speech':
      return 'noSpeechError';
    case 'network':
      return 'networkError';
    case 'language-not-supported':
      return 'langNotSupported';
    case 'aborted':
      return 'aborted';
    case 'audio-capture':
      return 'audioCaptureError';
    default:
      return 'error';
  }
}
