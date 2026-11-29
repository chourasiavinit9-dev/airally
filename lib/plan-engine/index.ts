/**
 * Barrel re-export for the daily clean-air plan engine (`buildRuleBasedPlan`,
 * `generateSmartDailyPlan`) and its modular subcomponents.
 */
export { buildRuleActions, buildPlanNarratives, getDisclaimers } from './formatting.ts';
export {
  LlmPlanPayloadSchema,
  parseStrictLlmPayload,
  verifyAndFinalizeLlmPlan,
  type LlmPlanPayload,
} from './grounding.ts';
export { generateSmartDailyPlan } from './orchestrator.ts';
export { buildRuleBasedPlan } from './ruleBased.ts';
