/**
 * Hybrid daily protection plan engine combining deterministic ₹0-first rule-based planning
 * (`buildRuleBasedPlan`) with tool-using GenAI explanations verified via numeric grounding.
 * Re-exports modular implementations under `lib/plan-engine/` to preserve all import paths.
 */
export { buildRuleBasedPlan, generateSmartDailyPlan } from './plan-engine/index.ts';
