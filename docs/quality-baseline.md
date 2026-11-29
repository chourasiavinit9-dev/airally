# Code Quality Baseline — Step 0

> **Generated**: 2026-11-29  
> **HEAD**: `e18f73e`  
> **Purpose**: Read-only snapshot before any refactor. All Group A–D edits will reference these numbers.

---

## 1. Files Over 300 Lines

| File                                              | Lines |
| ------------------------------------------------- | ----: |
| `src/components/DailyPlanView.tsx`                | 1 093 |
| `src/App.tsx`                                     |   966 |
| `src/lib/impactEngine.ts`                         |   860 |
| `src/lib/assumptions.ts`                          |   859 |
| `src/components/CommunityLedgerView.tsx`          |   801 |
| `lib/data-tools.ts`                               |   779 |
| `lib/plan-engine.ts`                              |   765 |
| `src/components/OnboardingModal.tsx`              |   715 |
| `src/components/VoiceChatView.tsx`                |   644 |
| `lib/assistant.ts`                                |   605 |
| `src/components/LiveMapView.tsx`                  |   593 |
| `src/components/RoomAuditorView.tsx`              |   573 |
| `src/components/RoutePlannerView.tsx`             |   570 |
| `lib/llm/provider.ts`                             |   530 |
| `src/components/widgets/TelemetryBentoGrid.tsx`   |   521 |
| `src/components/widgets/AirTimelineWidget.tsx`    |   516 |
| `src/components/widgets/DayPlannerWidget.tsx`     |   460 |
| `src/components/PrecisionCharts.tsx`              |   455 |
| `src/lib/scenarios.ts`                            |   438 |
| `src/components/widgets/WidgetFrame.tsx`          |   378 |
| `src/components/widgets/ExposureBudgetWidget.tsx` |   338 |
| `src/components/widgets/AirStatusWidget.tsx`      |   324 |

**Count**: 22 files exceed 300 lines.

---

## 2. Functions Over 60 Lines

| File                                            | Function                           | Start Line | Length (lines) |
| ----------------------------------------------- | ---------------------------------- | :--------: | :------------: |
| `lib/assistant.ts`                              | `answerWithAssistant`              |    349     |      257       |
| `lib/plan-engine.ts`                            | `buildRuleBasedPlan`               |    116     |      276       |
| `lib/plan-engine.ts`                            | `runner` (inner fn)                |    638     |      124       |
| `lib/data-tools.ts`                             | `fetchNearestOpenAqStations`       |    494     |       66       |
| `src/components/CommunityLedgerView.tsx`        | `renderCard`                       |    164     |       85       |
| `src/components/HacksLibraryView.tsx`           | `renderHackCard`                   |     67     |       79       |
| `src/components/widgets/TelemetryBentoGrid.tsx` | `renderWidgetById`                 |    175     |       91       |
| `src/lib/conversationReducer.ts`                | `conversationReducer`              |     73     |      126       |
| `src/lib/habits.ts`                             | `computeHabitSummary`              |     87     |      121       |
| `src/lib/impactEngine.ts`                       | `calculateExposureReceipt`         |    237     |      186       |
| `src/lib/impactEngine.ts`                       | `calculateExposureBudgetBreakdown` |    684     |      176       |
| `src/lib/planner.ts`                            | `buildDailyPlannerBlocks`          |     60     |       81       |
| `src/lib/scenarios.ts`                          | `evaluateTripScenarios`            |    249     |      148       |
| `src/lib/useVoiceChat.ts`                       | `useVoiceChat`                     |     87     |      113       |

**Count**: 14 functions exceed 60 lines.

---

## 3. Code Smell Counts

| Metric                            | Count | Location(s)                   |
| --------------------------------- | ----: | ----------------------------- |
| Explicit `any`                    |     0 | —                             |
| Non-null assertions (`!`)         |     0 | —                             |
| `as`-casts (total)                |   ~59 | See breakdown below           |
| `@ts-ignore` / `@ts-expect-error` |     0 | —                             |
| Empty catch blocks                |     0 | —                             |
| `console.log` (production)        |     1 | `server.ts:390` (startup msg) |
| TODO / FIXME                      |     0 | —                             |
| Commented-out code blocks         |     0 | —                             |

### `as`-cast Breakdown

| Category                                                | Count | Risk                                         |
| ------------------------------------------------------- | ----: | -------------------------------------------- |
| `as const` (legitimate, read-only tables)               |   10+ | ✅ None                                      |
| `window as unknown as { ... }` (browser API extensions) |     5 | ⚠️ Low — well-scoped                         |
| `JSON.parse(raw) as T` (unsafe unvalidated cast)        |     2 | 🔴 Fix in Step 2                             |
| `store.get(key) as T \| null` in `lib/cache.ts`         |     1 | ⚠️ Low — LRU generic                         |
| `as unknown as GeminiClientLike` in `provider.ts`       |     1 | ⚠️ Low — testability boundary, needs comment |
| `as keyof typeof dict.voice` in `VoiceChatView.tsx`     |     1 | ⚠️ Medium — replace with type guard          |
| Test-only `as unknown as typeof fetch` etc.             |   ~39 | ✅ Test-scoped, not production               |

---

## 4. Duplicate Logic

| Duplication                                          | Files                                                                             | Action                                       |
| ---------------------------------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------- |
| `extractJsonObject()` defined identically            | `lib/assistant.ts`, `lib/plan-engine.ts`                                          | Extract to `lib/utils/json.ts`               |
| `COST_ORDER = { free:0, low:1, medium:2 }`           | `lib/plan-engine.ts`, `src/lib/planner.ts`, `src/components/HacksLibraryView.tsx` | Move to `lib/constants.ts`                   |
| `BUDGET_RANK = { '0':0, '500':1, '5000':2 }`         | `lib/data-tools.ts`, `src/components/HacksLibraryView.tsx`                        | Move to `lib/constants.ts`                   |
| `JSON.parse(raw) as T` safe-parse pattern            | `lib/data-tools.ts`, `src/App.tsx`                                                | Consolidate into one `safeJsonParse<T>` util |
| `stIcon` + tile-layer setup (`t1`, `t2`)             | `src/components/LiveMapView.tsx`, `src/components/MiniLeafletMap.tsx`             | Extract to shared Leaflet helpers module     |
| `allowedNums` / `weatherNums` computed independently | `lib/assistant.ts`, `lib/plan-engine.ts`                                          | Consolidate or share constant                |

---

## 5. Missing Compiler Flags

The following strict flags are **not yet enabled** in `tsconfig.json`:

| Flag                               | Effect                                         |
| ---------------------------------- | ---------------------------------------------- |
| `noUnusedLocals`                   | Errors on unused local variables               |
| `noUnusedParameters`               | Errors on unused function parameters           |
| `noImplicitReturns`                | Errors on code paths that don't return a value |
| `noFallthroughCasesInSwitch`       | Errors on switch fallthrough                   |
| `forceConsistentCasingInFileNames` | Prevents mixed-case import paths               |

Enabling these may surface additional errors to fix in Step 1.

---

## 6. Missing Tooling

| Tool                                    | Status                                   |
| --------------------------------------- | ---------------------------------------- |
| ESLint (flat config)                    | ❌ Not configured — no `eslint.config.*` |
| Prettier                                | ❌ Not configured — no `.prettierrc`     |
| `.editorconfig`                         | ❌ Not present                           |
| `lint` / `format` / `check` npm scripts | ❌ Not present                           |

---

## 7. Naming Inconsistencies

| Issue                                                                       | Locations                                 | Severity |
| --------------------------------------------------------------------------- | ----------------------------------------- | -------- |
| Single-letter local vars (`H`, `W`, `a`, `b`, `c`, `s`, `t`, `v`, `x`, `y`) | `impactEngine.ts`, `scenarios.ts`, others | Medium   |
| `Icon` local component name reused                                          | 4+ component files                        | Low      |
| Mixed PascalCase / kebab-case in `lib/`                                     | Mostly consistent, minor outliers         | Low      |

---

## 8. Unused Files / Exports / Dependencies

> ⚠️ Full scan deferred to Step 5 (requires `noUnusedLocals` + `tsc` output + repo-wide import search).

**Likely candidates for removal** (to be confirmed in Step 5):

- `autoprefixer` — Tailwind v4 may bundle its own PostCSS; check if `postcss.config.*` references it
- `esbuild` — check if Vite uses it internally or if it's a direct devDep; search for `import 'esbuild'`

---

## 9. Bundle Size Baseline

| Artifact                         |                      Gzip Size |
| -------------------------------- | -----------------------------: |
| Initial JS shell (React, router) |                       ~78.4 kB |
| Full build output                | (record after `npm run build`) |

> Run `npm run build` and record exact sizes before Group A edits.

---

## 10. Scores at Baseline

| Category                    |     Score |
| --------------------------- | --------: |
| **Code Quality**            |    **88** |
| Security                    |        99 |
| Efficiency                  |       100 |
| Testing                     |        99 |
| Accessibility               |        98 |
| Problem Statement Alignment |       100 |
| **Overall**                 | **96.62** |

**Goal**: Code Quality → 98–100. All other categories must not drop.

---

## 11. Priority Findings Summary

1. 🔴 **`JSON.parse(raw) as T`** in 2 places — unsafe casts; Zod narrowing needed (Step 2)
2. 🔴 **`extractJsonObject` defined twice** — clearest duplication to fix (Step 4)
3. 🟠 **`COST_ORDER` table defined 3 times** — single source of truth needed (Step 4)
4. 🟠 **22 files > 300 lines, 14 fns > 60 lines** — split in Step 3 (riskiest group)
5. 🟠 **ESLint + Prettier missing** — add in Step 1
6. 🟡 **`console.log` in `server.ts:390`** — change to `console.info` (Step 6)
7. 🟡 **5 missing compiler flags** — add in Step 1
8. 🟡 **Single-letter local vars** — rename in Step 7
