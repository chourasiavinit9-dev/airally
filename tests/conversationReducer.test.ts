/**
 * Conversation reducer unit tests.
 * Pure — no browser APIs.
 */
import { describe, it, expect } from 'vitest';
import {
  conversationReducer,
  initialConversationState,
  mapSpeechError,
  type ConversationState,
} from '../src/lib/conversationReducer.ts';

function state(overrides: Partial<ConversationState> = {}): ConversationState {
  return { ...initialConversationState, ...overrides };
}

describe('conversationReducer', () => {
  it('ADD_USER_MESSAGE adds a user message', () => {
    const s = conversationReducer(state(), {
      type: 'ADD_USER_MESSAGE',
      payload: { content: 'Hello', source: 'text' },
    });
    expect(s.messages).toHaveLength(1);
    expect(s.messages[0].role).toBe('user');
    expect(s.messages[0].content).toBe('Hello');
    expect(s.messages[0].source).toBe('text');
    expect(s.error).toBeNull();
  });

  it('ADD_USER_MESSAGE removes the interim bubble first', () => {
    const withInterim: ConversationState = {
      ...state(),
      messages: [
        {
          id: '__interim__',
          role: 'user',
          content: 'draft…',
          time: new Date(),
          isInterim: true,
          source: 'voice',
        },
      ],
    };
    const s = conversationReducer(withInterim, {
      type: 'ADD_USER_MESSAGE',
      payload: { content: 'Final', source: 'voice' },
    });
    expect(s.messages).toHaveLength(1);
    expect(s.messages[0].isInterim).toBeFalsy();
    expect(s.messages[0].content).toBe('Final');
  });

  it('UPDATE_INTERIM creates an interim bubble', () => {
    const s = conversationReducer(state(), {
      type: 'UPDATE_INTERIM',
      payload: { content: 'hel…' },
    });
    expect(s.messages).toHaveLength(1);
    expect(s.messages[0].id).toBe('__interim__');
    expect(s.messages[0].isInterim).toBe(true);
  });

  it('UPDATE_INTERIM updates existing interim bubble in-place', () => {
    const s1 = conversationReducer(state(), {
      type: 'UPDATE_INTERIM',
      payload: { content: 'hel' },
    });
    const s2 = conversationReducer(s1, {
      type: 'UPDATE_INTERIM',
      payload: { content: 'hello' },
    });
    expect(s2.messages).toHaveLength(1);
    expect(s2.messages[0].content).toBe('hello');
  });

  it('FINALIZE_INTERIM converts interim to a real message', () => {
    const s1 = conversationReducer(state(), {
      type: 'UPDATE_INTERIM',
      payload: { content: 'hello' },
    });
    const s2 = conversationReducer(s1, { type: 'FINALIZE_INTERIM' });
    expect(s2.messages[0].isInterim).toBe(false);
    expect(s2.messages[0].id).not.toBe('__interim__');
  });

  it('ADD_ASSISTANT_TYPING adds a typing indicator', () => {
    const s = conversationReducer(state(), { type: 'ADD_ASSISTANT_TYPING' });
    expect(s.messages).toHaveLength(1);
    expect(s.messages[0].id).toBe('__typing__');
    expect(s.messages[0].isTyping).toBe(true);
  });

  it('ADD_ASSISTANT_TYPING is idempotent (does not add twice)', () => {
    const s1 = conversationReducer(state(), { type: 'ADD_ASSISTANT_TYPING' });
    const s2 = conversationReducer(s1, { type: 'ADD_ASSISTANT_TYPING' });
    expect(s2.messages.filter((m) => m.id === '__typing__')).toHaveLength(1);
  });

  it('RESOLVE_ASSISTANT removes typing indicator and adds assistant message', () => {
    const s1 = conversationReducer(state(), { type: 'ADD_ASSISTANT_TYPING' });
    const s2 = conversationReducer(s1, {
      type: 'RESOLVE_ASSISTANT',
      payload: { content: 'Here is your plan.' },
    });
    expect(s2.messages.some((m) => m.isTyping)).toBe(false);
    expect(s2.messages[s2.messages.length - 1].role).toBe('assistant');
    expect(s2.messages[s2.messages.length - 1].content).toBe('Here is your plan.');
  });

  it('ADD_SYSTEM_NOTICE adds a centered system message', () => {
    const s = conversationReducer(state(), {
      type: 'ADD_SYSTEM_NOTICE',
      payload: { content: 'Network error.' },
    });
    expect(s.messages[0].role).toBe('system');
    expect(s.messages[0].content).toBe('Network error.');
  });

  it('SET_STATUS updates status', () => {
    const s = conversationReducer(state(), { type: 'SET_STATUS', payload: 'listening' });
    expect(s.status).toBe('listening');
  });

  it('SET_ERROR sets the error field', () => {
    const s = conversationReducer(state(), { type: 'SET_ERROR', payload: 'Something broke' });
    expect(s.error).toBe('Something broke');
  });

  it('CLEAR_ERROR clears error', () => {
    const s = conversationReducer({ ...state(), error: 'boom' }, { type: 'CLEAR_ERROR' });
    expect(s.error).toBeNull();
  });

  it('RETRY_LAST removes typing bubble and clears error', () => {
    const s1 = conversationReducer(state(), { type: 'ADD_ASSISTANT_TYPING' });
    const s2 = conversationReducer({ ...s1, error: 'failed' }, { type: 'RETRY_LAST' });
    expect(s2.messages.some((m) => m.isTyping)).toBe(false);
    expect(s2.error).toBeNull();
  });

  it('barge-in scenario: speaking → new user message lands correctly', () => {
    const s1 = conversationReducer(state(), { type: 'SET_STATUS', payload: 'speaking' });
    const s2 = conversationReducer(s1, { type: 'SET_STATUS', payload: 'listening' });
    const s3 = conversationReducer(s2, {
      type: 'ADD_USER_MESSAGE',
      payload: { content: 'Stop and listen to this', source: 'voice' },
    });
    expect(s3.messages[0].content).toBe('Stop and listen to this');
  });
});

describe('mapSpeechError', () => {
  it.each([
    ['not-allowed', 'permissionDenied'],
    ['permission-denied', 'permissionDenied'],
    ['no-speech', 'noSpeechError'],
    ['network', 'networkError'],
    ['language-not-supported', 'langNotSupported'],
    ['aborted', 'aborted'],
    ['audio-capture', 'audioCaptureError'],
    ['unknown-code', 'error'],
  ])('maps %s → %s', (code, expected) => {
    expect(mapSpeechError(code)).toBe(expected);
  });
});
