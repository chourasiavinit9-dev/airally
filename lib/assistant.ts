/**
 * Conversational Air-Quality Assistant Engine (`POST /api/assistant`).
 * Re-exports the modular implementations under `lib/assistant/` to preserve all import paths.
 */
export {
  answerWithAssistant,
  AssistantRequestSchema,
  AssistantTurnSchema,
  clearAssistantCache,
  detectMedicalRedFlag,
  isPromptInjectionAttempt,
  type AssistantDependencies,
  type AssistantResponsePayload,
  type AssistantSourceItem,
  type AssistantWhyItem,
} from './assistant/index.ts';
