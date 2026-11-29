# `lib/` — Server Domain Engines, Security, Caching & Shared Contracts

Modules in `lib/` execute primarily on the Node.js Express backend (`server.ts`), with a small set of pure-TypeScript shared modules (`constants.ts`, `json.ts`, `timeFormat.ts`, `types.client.ts`) imported safely by the browser bundle.

## Server vs Client Boundary

- **`types.client.ts`** — Pure TypeScript domain interfaces and union types (`zero` runtime imports) shared across `lib/` and `src/`.
- **`types.server.ts`** — Full Zod runtime schemas (`HouseholdProfileSchema`, `AirQualitySnapshotSchema`, `DailyPlanResponseSchema`, etc.) used on the Express API boundary and in upstream validation.
- **`types.ts`** — Convenience barrel re-exporting both `types.client.ts` and `types.server.ts` for server and test consumers. **Browser code in `src/` must only use `import type` or import from `types.client.ts`**, never bundling server Zod schemas into Vite chunks.

## Key Modules

| File / Folder                                                       | Responsibility                                                                                                                                 |
| :------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| `assistant.ts`                                                      | Safety-gated Q&A pipeline (EN/HI/BN medical red-flag gate, injection filter, TF-IDF retrieval, optional LLM answer + numeric grounding check). |
| `data-tools.ts`                                                     | Open-Meteo AQ/weather & OpenAQ v3 ground-station fetching, 3-hour live freshness gate, geocoding, static JSON loaders (`data/`).               |
| `plan-engine.ts`                                                    | Tool-calling GenAI planner + deterministic rule-based `buildRuleBasedPlan()` fallback enforcing ₹0-first actions and vulnerable overrides.     |
| `room-auditor.ts`                                                   | Vision audit for uploaded JPG/PNG photos (RAM buffer only) against `data/room_features.json` allowlist, plus deterministic demo fallback.      |
| `llm/provider.ts`                                                   | Unified `LLM_PROVIDER` selector (`anthropic`, `gemini`, `none`), 15s timeout + retry, returning discriminated `LlmResult`.                     |
| `prompts/system.ts`                                                 | Prompt templates and localized EN/HI/BN `verifyNumericGrounding()` check preventing hallucinated AQI/PM2.5 figures.                            |
| `retrieval.ts`                                                      | Dependency-free cross-lingual (EN/HI/BN) TF-IDF retriever over `data/guidance.json` and `data/hacks.json`.                                     |
| `inputGuard.ts`                                                     | Zero-trust input sanitizer (`guardFreeText`) blocking XSS, prompt injections, phishing links, and high-entropy mash strings; `encodeHtml()`.   |
| `errors.ts`                                                         | Typed `AirAllyError` domain hierarchy (`ValidationError`, `RateLimitError`, `SecurityViolationError`, `UpstreamError`, `LlmGroundingError`).   |
| `cache.ts`, `lruCache.ts`, `hash.ts`                                | O(1) doubly-linked `LruCache`, FNV-1a cache keys, and promise coalescing (`withCoalescing`).                                                   |
| `constants.ts`, `json.ts`, `timeFormat.ts`, `async.ts`, `logger.ts` | Pure shared constants/math/hour-formatting/safe JSON helpers and compact error-safe server logger.                                             |
| `exposure.ts`, `ledger.ts`, `assumptions.ts`                        | Re-export facades delegating deterministic exposure and community math to `src/lib/`.                                                          |
