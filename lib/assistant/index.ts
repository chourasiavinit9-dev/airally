/**
 * Barrel re-export preserving every public type, schema, and function exported by `lib/assistant.ts`.
 */
export {
  answerWithAssistant,
  clearAssistantCache,
  type AssistantDependencies,
} from './orchestrator.ts';
export { composeRetrievalResponse, toSourceItem } from './retrievalResponse.ts';
export {
  AssistantRequestSchema,
  AssistantTurnSchema,
  detectMedicalRedFlag,
  isPromptInjectionAttempt,
  isWithinSupportedScope,
  type ParsedAssistantRequest,
} from './safety.ts';
export {
  getDisclaimer,
  injectionRefusalAnswer,
  redFlagAnswer,
  unsupportedAnswer,
} from './templates.ts';
export type { AssistantResponsePayload, AssistantSourceItem, AssistantWhyItem } from '../types.ts';
