# `src/lib/` — Browser-Safe Engines, Hooks & State Management

Modules in `src/lib/` run directly in the React SPA / PWA (and may be re-exported cleanly for server-side deterministic calculations via `lib/exposure.ts` and `lib/ledger.ts`). **Files here must never import Node built-ins (`node:fs`, `node:crypto`), server secrets, or `lib/types.server.ts`.**

## Split vs `lib/`

- **`lib/`** handles HTTP routing helpers, API keys, upstream network fetches (`Open-Meteo`, `OpenAQ`, `Nominatim`, `OpenRouteService`), server-side Zod validation, rate-limiting, and GenAI tool execution.
- **`src/lib/`** owns pure deterministic physics/AQI calculations, offline `localStorage` caching, permissive client response validation (`clientSchemas.ts`), React hooks/reducers, and locale utilities so the entire UI functions offline with zero server dependency.

## Key Modules

| File / Folder                                                | Responsibility                                                                                                                                                     |
| :----------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `impactEngine.ts`                                            | 24h baseline vs planned exposure receipt (`µg/m³·h` `{ low, mid, high }` ranges), dot-grid budget math, India CPCB NAQI / US EPA AQI math, and dual ledger totals. |
| `assumptions.ts`                                             | Cited physical infiltration, cooking, mask, purifier, transport, and community planning factors (`verified` / `"Illustrative"` flags).                             |
| `aqi.ts`                                                     | Member-sensitivity PM2.5 thresholds, 24h timeline segment classification, and `SafeWindowCountdown` discriminated union calculator.                                |
| `clientSchemas.ts`                                           | Lightweight structural `z.custom` validators for `fetchValidatedJson` calls and offline storage without pulling server Zod AST classes.                            |
| `browserApis.ts`                                             | Typed DOM/browser guards (`fetchValidatedJson`, `writeStorageJson`, `copyTextToClipboard`, `getSpeechRecognitionConstructor`, iOS PWA check).                      |
| `offlineCache.ts`                                            | Location-keyed `localStorage` snapshot cache (`airally_offline_cache_v1`) and `useOnlineStatus()` React hook.                                                      |
| `habits.ts`                                                  | `localStorage` habit streak persistence (`HabitLogSchema`), 35-day heatmap generator, and bounded `[0, 1]` 5-axis radar scoring.                                   |
| `planner.ts`                                                 | Non-overlapping daily schedule block builder and timeline playhead math (`DayPlannerWidget`).                                                                      |
| `scenarios.ts`                                               | Commute route & what-if exposure/CO₂/cost/time simulator (`RoutePlannerView`).                                                                                     |
| `communityBoard.ts`                                          | Neighbourhood pledge aggregation enforcing the `k >= 5` privacy suppression gate.                                                                                  |
| `conversationReducer.ts` & `useVoiceChat.ts`                 | Typed Ask thread state machine + Web Speech API voice-to-text & playback lifecycle (`VoiceChatView`).                                                              |
| `noCostMode.ts`, `schoolMode.ts`, `voiceGuide.ts`, `intl.ts` | ₹0-first action filter, opt-in school brief generator, Web Speech TTS helper, and EN/HI/BN `Intl` wrappers.                                                        |
