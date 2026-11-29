# AirAlly — GenAI Winter Smog Decision Engine

> **Hack2skill / Prompt Wars Submission.** A production-grade, GenAI-powered decision engine that turns live air-quality data, weather inversions, household routines, and room photos into timed ₹0-first daily protection plans, verifiable impact receipts, and community emissions tracking — with zero-cost deterministic offline fallback.

---

## 🔗 Quick Links

| Resource              | Details                                                                                   |
| :-------------------- | :---------------------------------------------------------------------------------------- |
| **GitHub Repository** | https://github.com/chourasiavinit9-dev/airally (Public · Single branch `main` · `< 3 MB`) |
| **Live Deployment**   | https://airally-production.up.railway.app (Railway · Docker production build)             |
| **Architecture Spec** | [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)                                            |

---

## 🏭 Chosen Vertical

**Urban Air Pollution & Winter Smog Resilience for Families.**

Target persona: a working parent in a smog-hit Indian city (Asansol, Bankura, Kolkata, Delhi NCR) with school-going children and an elderly parent — limited budget, limited time, needing **actionable, hour-by-hour guidance** calibrated to **India CPCB NAQI** (with one-tap US EPA AQI toggle), not just raw pollution charts.

---

## 🧠 Approach and Logic

> **Core rule: Math in code, language in the LLM.**
> Every exposure range, WHO guideline ratio, India CPCB NAQI / US EPA AQI index, room risk score, and community emission is calculated deterministically in `lib/` and `src/lib/`. LLMs explain and personalise tool outputs — never invent numbers.

```mermaid
flowchart TD
    A["Household Profile & Location\n(GPS / City Search · members · commute)"] --> B["Zero-Trust Input Guard & Security Gate\n(guardFreeText · rate limiters · Zod)"]
    B --> C["LruCache O(1) + FNV-1a + Request Coalescing\n(withCoalescing stampede prevention)"]
    C --> D1["Open-Meteo CAMS & Weather\n(local utc_offset · live PM2.5)"]
    C --> D2["OpenAQ v3 Ground Stations\n(25 km radius · 3h freshness gate)"]
    D1 & D2 --> E["Deterministic Decision Engines"]
    E --> E1["Plan Engine\n(₹0-first · vulnerable overrides)"]
    E --> E2["Impact Receipt\nµg/m³-hours low/mid/high"]
    E --> E3["Route/What-If Simulator\n(exposure · CO₂ · cost · time)"]
    E --> E4["Community Dual Ledger\n(PM2.5 g · CO₂ kg · k≥5 privacy)"]
    E --> E5["Safety-Gated Assistant\n(TF-IDF retrieval · red-flag gate)"]
    E1 & E2 & E3 & E4 & E5 --> F["Unified LLM Selector\n(Anthropic / Gemini / none)\nlib/llm/provider.ts"]
    F --> F1["Numeric Grounding Validator\n(EN/HI/BN · tolerance ±1.1)\nverifyNumericGrounding"]
    F1 --> G["React PWA\n(India NAQI / US AQI · EN/HI/BN · Offline SW)"]
```

**Five design principles:**

1. **India-first clarity.** Displays **India CPCB NAQI** (`Good`, `Satisfactory`, `Moderate`, `Poor`, `Very Poor`, `Severe`) by default with a live `IN AQI | US AQI` toolbar toggle across widgets, gauges, maps, and CSV exports.
2. **Freshness-gated live data.** Nearby active OpenAQ CPCB stations appear on the map, while a strict 3-hour recency gate (`isStationFreshForLiveCurrent`) prevents stale 9-hour-old morning peaks from overriding real-time Open-Meteo readings.
3. **Rules first, LLM second.** Deterministic TypeScript handles all safety overrides and exposure math. When `ANTHROPIC_API_KEY` or `GEMINI_API_KEY` (with matching model env var) is configured via `lib/llm/provider.ts`, tool-use plans and grounded explanations pass `verifyNumericGrounding` before reaching the user.
4. **Equity by default.** Zero-cost (`₹0`) actions come first; paid upgrades stay collapsed under "Later, when you can".
5. **Honest uncertainty & clear Demo Mode.** Every estimate reports a `low/mid/high` range, unverified constants are flagged `"Illustrative"`, and Demo Simulation shows an unmistakable banner with a one-click return to live readings.

---

## ⚙️ How the Solution Works

|  Step | What Happens                                                                                                                                                                                                                                                                                             |
| ----: | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1** | User shares GPS or searches their city → server runs `guardFreeText()` + Zod validation, then fetches Open-Meteo live PM2.5/weather and active OpenAQ v3 stations (O(1) `LruCache` + `withCoalescing` stampede prevention).                                                                              |
| **2** | Local timezone hour is derived from Open-Meteo `utc_offset_seconds` (unaffected by UTC server clocks), and PM2.5 converts cleanly to **India CPCB NAQI** (`pm25ToIndiaAqi`) and **US EPA AQI** (`pm25ToUsAqi`).                                                                                          |
| **3** | `calculateExposureReceipt()` computes 24-hour baseline vs. planned µg/m³-hour ranges against the **WHO 2021 15 µg/m³** guideline.                                                                                                                                                                        |
| **4** | `generateSmartDailyPlan()` passes sanitized household context through `lib/llm/provider.ts` (`anthropic` or `gemini` tool-use: `get_air_quality`, `get_forecast`, `calc_exposure`, `get_hacks`) → `verifyNumericGrounding()` → Zod schema validation (with deterministic `buildRuleBasedPlan` fallback). |
| **5** | The **safety-gated assistant** (`/api/assistant`) checks for red-flag medical symptoms deterministically first, runs TF-IDF retrieval from `data/guidance.json` (WHO/CPCB verified), then uses the LLM for grounded natural-language explanations.                                                       |
| **6** | React PWA renders the Telemetry Bento dashboard, Daily Plan with AI/Rule-based badge, Clean-Air Route Planner, Live Map (OSM + CARTO fallback), Room Auditor, Community Ledger, and the VoiceChatView Ask assistant — all in EN / HI / BN with Noto Sans Devanagari / Bengali font loading.              |
| **7** | Offline: service worker (`vite-plugin-pwa`) precaches the shell; `offlineCache.ts` stores the last air snapshot + guidance in `localStorage` so the app works without network.                                                                                                                           |

---

## 🚀 Quick Start

```bash
# 1. Clone
git clone https://github.com/chourasiavinit9-dev/airally.git
cd airally

# 2. Install
npm install

# 3. Configure (zero keys = rule-based fallback, works fully offline)
cp .env.example .env
# Optional: add GEMINI_API_KEY=... and GEMINI_MODEL=gemini-2.0-flash
#           add ANTHROPIC_API_KEY=... and ANTHROPIC_MODEL=claude-3-5-haiku-20241022
# Optional: add OPENAQ_API_KEY=... for higher OpenAQ rate limits
# Optional: add OPENROUTER_API_KEY=... OPENROUTESERVICE_API_KEY=... for routing features

# 4. Dev server
npm run dev              # Express server + Vite HMR

# 5. Test, typecheck, lint & format check
npm test                 # 298 tests across 20 suites (~2.8 s)
npm run typecheck        # tsc --noEmit: 0 errors (strict: true, noImplicitAny, noUnusedLocals)
npm run lint             # eslint .: 0 errors
npm run check            # runs typecheck + lint + format:check + test

# 6. Production build
npm run build && npm start
```

**Zero-API-key mode works fully out-of-the-box** — all plans, exposure math, routes, and contrast checks use deterministic TypeScript engines with no LLM.

**Free GenAI tier:** Set `LLM_PROVIDER=gemini`, `GEMINI_API_KEY=<your-free-key>`, `GEMINI_MODEL=gemini-2.0-flash` for AI-enhanced plan explanations, room vision analysis, and the Ask assistant (free quota).

---

## 📐 Assumptions Made

| Assumption                                          | Rationale                                                                                                                                                                 |
| :-------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **India CPCB NAQI is the primary display**          | The 85 % majority of target users are in Indian cities regulated under CPCB air standards. US EPA AQI is provided as a one-tap toggle for researchers and diaspora users. |
| **WHO 2021 PM2.5 guideline = 15 µg/m³/day**         | The most current scientific consensus. Flagged as guideline, not regulatory limit — India's NAAQS 24h standard is 60 µg/m³.                                               |
| **Open-Meteo CAMS is the primary PM2.5 source**     | Free, global, 1 km resolution, updated hourly. When an OpenAQ ground station is fresh (< 3 h), it overrides the modelled value for hyper-local accuracy.                  |
| **Budget tier `₹0` actions are always shown first** | Equity-first design — many households in target cities have limited discretionary spending during winter months.                                                          |
| **LLM never originates numbers**                    | All µg/m³, AQI, temperature, and exposure values come from the data layer. `verifyNumericGrounding()` enforces this programmatically.                                     |
| **Hindi and Bengali strings are machine-drafted**   | Native-speaker review is recommended before clinical deployment. All unreviewed strings are flagged `reviewed: false` in `src/i18n/_meta.json`.                           |
| **k ≥ 5 privacy gate on community ledger**          | Emissions data aggregated below 5 contributors is withheld to prevent individual household identification.                                                                |

---

## 🏆 Evaluation Focus Areas

| Impact    | Category                        | Implementation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| :-------- | :------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 🔴 HIGH   | **Problem Statement Alignment** | Direct vertical match: winter smog households in Indian cities. India CPCB NAQI primary display, WHO 2021 baselines cited (`data/guidance.json` 12 entries `verified:true`), `₹0`-first equity-first planning, school-run hours, vulnerable member overrides (child/asthma/elderly), thermal inversion windows, 3-language support (EN/HI/BN). Real-world deployable at https://airally-production.up.railway.app.                                                                                                                                                                                 |
| 🔴 HIGH   | **Code Quality**                | `strict: true`, `noImplicitAny`, `noUnusedLocals`, `noUnusedParameters` → 0 errors on `tsc --noEmit`. **0 explicit `any`** and **0 non-null `!` assertions**. Typed `AirAllyError` domain hierarchy (`ValidationError`, `RateLimitError`, `SecurityViolationError`, `UpstreamError`, `LlmGroundingError`). Conventional commits. TSDoc on exported lib functions. Modular `lib/` → `src/lib/` → `src/components/` separation.                                                                                                                                                                      |
| 🔴 HIGH   | **Security & Safety**           | Zero-trust `guardFreeText` gate: XSS (`<script>`, `<iframe>`, `javascript:`), prompt injection (JAILBREAK/IGNORE/ACT AS), phishing (crypto/UPI extortion, bit.ly shortlinks), keyboard-mash entropy (`/([a-zA-Z0-9])\1{5,}/`). Magic-byte MIME validation for room photos (JPEG `FFD8FF` / PNG `89504E47`). Dual rate limiting: burst `5 req/3s` + sliding-window `10 req/min` on AI endpoints; global `120 req/min`. `100 KB` JSON payload ceiling. Production CSP headers. API keys server-side only, never in `dist/`.                                                                          |
| 🟡 MEDIUM | **Efficiency & Resource Usage** | O(1) doubly-linked `LruCache` (500 upstream / 100 plan / 100 assistant items) with per-entry TTL. 32-bit FNV-1a microsecond `makeCacheKey`. `withCoalescing` stampede prevention across AQ, stations, geocoding, plan generation, and `/api/assistant`. 15 s `AbortController` timeout + 1 retry on LLM calls. `React.lazy()` code-splitting keeps initial entry JS at `~66.7 kB` gzipped (`~70.6 kB` dev) while deferring Leaflet (`~43 kB` gzipped), Room Auditor, Routes, Hacks, Ask, and Ledger until opened.                                                                                  |
| 🟡 MEDIUM | **Testing & Verification**      | **20 Vitest suites · 298 tests · ~2.6 s · 100 % pass rate.** Suites: `validators` (36), `security-attacks` (35), `genai-provider-and-assistant` (26), `route-factory` (24), `conversationReducer` (22), `domain-errors` (22), `efficiency-cache` (19), `accessibility-contrast` (14), `server` (14), `additionalFeatures` (12), `i18n-parity` (12), `rate-limit` (11), `telemetryWidgets` (11), `grounding-and-audit` (10), `client-schemas-contract` (9), `impactEngine` (7), `exposure` (4), `genai-provider-and-components` (4), `differential-baseline` (3), `differential-engine-habits` (3). |
| 🟢 LOW    | **Accessibility & Polish**      | Mathematical WCAG 2.1 AA contrast suite (4.5:1 normal / 3:1 large text). Dual-cue badges (colour + icon + text). Skip-to-content link, `<main>`/`<nav>`/`<header>` landmarks, `role="log"`, `aria-live="polite"`, `aria-label` on controls, `≥ 44 px` tap targets. Light / High-Contrast AAA / Dark themes. Noto Sans Devanagari (HI) + Noto Sans Bengali (BN) font loading on language change. `lang` attribute updated on `<html>`.                                                                                                                                                              |

---

## 🤖 Where GenAI Is Used

| Feature                  | Location              | LLM Role                                                                                                  | Fallback                                          |
| :----------------------- | :-------------------- | :-------------------------------------------------------------------------------------------------------- | :------------------------------------------------ |
| **Daily Plan Explainer** | `lib/plan-engine.ts`  | Tool-use JSON: `get_air_quality`, `get_forecast`, `calc_exposure`, `get_hacks` → `verifyNumericGrounding` | `buildRuleBasedPlan()` — deterministic TypeScript |
| **Room Vision Auditor**  | `lib/room-auditor.ts` | Vision: identify ventilation issues in uploaded photo → allowlist filter                                  | "demo-vision" fixture (12 items)                  |
| **Ask Assistant**        | `lib/assistant.ts`    | Context: live AQ + TF-IDF guidance + history → grounded prose answer                                      | TF-IDF template answer (no LLM)                   |
| **Provider Selection**   | `lib/llm/provider.ts` | `LLM_PROVIDER` env → Anthropic / Gemini / none; prefers Anthropic                                         | `none` → all features degrade gracefully          |
| **Status Indicator**     | `GET /api/ai-status`  | Returns `{enabled, provider, features}` from env presence only                                            | Always responds — no key exposure                 |

> AI on/off status is shown in the app header as a small chip: **"AI on (Gemini)"** or **"AI off (rule-based mode)"** with a tooltip.
> Hindi and Bengali strings are machine-drafted and need native-speaker review before clinical deployment.

---

## 🛡️ Security Details

- API keys live strictly in server environment variables and are never bundled into `dist/`.
- Every query/body passes Zod schema validation + `guardFreeText()` (`lib/inputGuard.ts`), throwing `SecurityViolationError` (HTTP `400`) on `<script>`, event handlers, prompt injections, or phishing indicators.
- Dual burst (`5 req/3s`) and sliding-window (`10 req/min`) rate limiting protects AI endpoints, alongside a `100 KB` JSON payload ceiling and global `120 req/min` guard.
- Uploaded room photos (`<= 5 MB`) stay in RAM (`multer.memoryStorage()`), are checked by magic bytes (`detectImageType`), and are zeroed out in `finally`.
- Leaflet map popups sanitize all user-originated strings via `encodeHtml()` before inserting into DOM.
- Production CSP (`Content-Security-Policy`) includes `img-src` for OSM + CARTO tile CDNs only.

---

## 🧪 Testing Suites (`npm test`)

```
npm test    →  20 test files  |  298 tests  |  ~2.6 s  |  0 failures
```

| Suite                                    | What It Tests                                                                                                                                                                                   |
| :--------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `validators.test.ts`                     | Zod schema validation, enum guards, boundary edge cases for all profile fields (36 tests)                                                                                                       |
| `security-attacks.test.ts`               | XSS vectors (`<script>`, `<iframe>`, `javascript:`), prompt injection, phishing heuristics, keyboard-mash entropy, malware magic bytes, `SecurityViolationError` (35 tests)                     |
| `domain-errors.test.ts`                  | Typed `AirAllyError` hierarchy, HTTP statuses, `instanceof` discriminated catches (22 tests)                                                                                                    |
| `efficiency-cache.test.ts`               | FNV-1a 32-bit hashing (determinism, distribution, avalanche), O(1) `LruCache` eviction & TTL, `makeCacheKey`, `withCoalescing` stampede prevention (19 tests)                                   |
| `accessibility-contrast.test.ts`         | Mathematical WCAG 2.1 AA contrast ratios (4.5:1) for status colours & themes (14 tests)                                                                                                         |
| `rate-limit.test.ts`                     | Burst + sliding-window IP throttling; `RateLimitError`; `Retry-After` header (11 tests)                                                                                                         |
| `route-factory.test.ts`                  | API route resilience, oversized body blocking, error shape conformance (24 tests)                                                                                                               |
| `exposure.test.ts`                       | PM2.5 → US EPA AQI piecewise linear conversion, schedule building, boundary edge cases (4 tests)                                                                                                |
| `impactEngine.test.ts`                   | Exposure receipt calculation, cigarette-equivalent aid, community dual ledger math, k-anonymity gate (7 tests)                                                                                  |
| `server.test.ts`                         | `/api/plan`, `/api/geocode`, `/api/health` validation; CSP & security headers; live XSS + prompt-injection `400` integration (14 tests)                                                         |
| `grounding-and-audit.test.ts`            | LLM numeric grounding EN/HI/BN digit normalisation, room allowlist filtering, India CPCB NAQI, OpenAQ 3 h freshness gate (10 tests)                                                             |
| `i18n-parity.test.ts`                    | EN/HI/BN key-set parity (zero missing keys), `t()` EN fallback, `Intl.NumberFormat` locale formatting (12 tests)                                                                                |
| `conversationReducer.test.ts`            | Chat thread state machine, interim transcript handling, Web Speech API error code mapping (22 tests)                                                                                            |
| `additionalFeatures.test.tsx`            | Route simulator, ₹0 mode, School Mode, voice availability, offline cache, k-anonymity privacy gate (12 tests)                                                                                   |
| `telemetryWidgets.test.tsx`              | Telemetry Bento widgets, reduced motion, India NAQI / US AQI switching, radar/heatmap boundary conditions (11 tests)                                                                            |
| `genai-provider-and-assistant.test.ts`   | Provider selection, 15 s timeout/retry fallback, EN/HI/BN digit grounding, assistant red-flag/injection gates, TF-IDF, LRU cache/coalescing, `/api/ai-status` & `/api/assistant` 429 (26 tests) |
| `genai-provider-and-components.test.tsx` | `AiStatusChip`, `"Explained by AI"`/`"Rule-based"` badge, `VoiceChatView` mic hiding & Why-panel toggle, `LiveMapView` reload/loading/dataSaver `.leaflet-container` lifecycle (4 tests)        |
| `client-schemas-contract.test.ts`        | Contract tests validating every `fetchValidatedJson` client schema, `/api/air-quality`, and `/api/plan` against live Express responses (9 tests)                                                |
| `differential-baseline.test.ts`          | Regression parity vs `e18f73e` across PM2.5 sweep (`0..600` step `0.5`) and HTTP status/JSON error parity (3 tests)                                                                             |
| `differential-engine-habits.test.ts`     | Differential parity vs `e18f73e` across 2,304 `impactEngine` grid inputs and `habits` validation/score cases (3 tests)                                                                          |

---

## 📁 Project Structure

```text
airally/
├── server.ts                  # Express app factory (`createApp`) & HTTP API gateway
├── server/
│   └── security.ts            # Production CSP, security headers, IP rate limiters, magic-byte check
├── lib/                       # Server-side engines, upstream clients, caching, security & shared contracts (see lib/README.md)
│   ├── types.client.ts        # Zero-runtime shared TypeScript interfaces imported by browser & server
│   ├── types.server.ts        # Full server/API Zod runtime schemas
│   ├── types.ts               # Re-export barrel for server and tests
│   ├── data-tools.ts          # Open-Meteo, OpenAQ (3h freshness gate), Nominatim, static data loaders
│   ├── plan-engine.ts         # GenAI tool-use daily planner + deterministic rule-based fallback
│   ├── assistant.ts           # Safety-gated Q&A assistant (medical red-flag gate + TF-IDF)
│   ├── room-auditor.ts        # RAM-only vision room audit + allowlist filter
│   ├── llm/provider.ts        # Unified Anthropic / Gemini / none provider selector
│   ├── prompts/system.ts      # System prompts + EN/HI/BN numeric grounding validator
│   └── ...                    # cache.ts, lruCache.ts, hash.ts, inputGuard.ts, errors.ts, retrieval.ts, constants.ts, json.ts, timeFormat.ts
├── src/
│   ├── App.tsx                # Root SPA shell, navigation tabs, theme toggle, onboarding & lazy routes
│   ├── main.tsx               # React entry mount & global error boundary / PWA setup
│   ├── lib/                   # Browser-safe deterministic physics, AQI, habits, voice & offline cache (see src/lib/README.md)
│   ├── components/            # Onboarding, Plan, Map, Route Planner, Room Auditor, Hacks, Ledger, Ask
│   │   └── widgets/           # Telemetry Bento Grid (Status, Timeline, Exposure Budget, Day Planner, Streak)
│   ├── utils/                 # Display helpers (`aqiUi.ts`, `leafletHelpers.ts`)
│   ├── i18n/                  # EN / HI / BN translation bundles (`en.json`, `hi.json`, `bn.json`) & `_meta.json`
│   └── styles/tokens.css      # Light, AAA High-Contrast, and Dark design tokens
├── data/                      # Grounded guidance (`guidance.json`), hacks (`hacks.json`), room allowlist, demo fixtures
├── tests/                     # 20 Vitest suites (298 tests) + shared setup/fixtures in `tests/helpers/`
└── docs/                      # `ARCHITECTURE.md` & Step 0 `quality-baseline.md`
```

---

## 🏗️ Architecture and Conventions

- **Server vs Client Separation:** Server-only logic, API keys, upstream fetchers, and strict Zod schemas stay in `server.ts`, `server/`, and `lib/` ([lib/README.md](./lib/README.md)). Browser-safe math, reducers, offline caching, and permissive `z.custom` API response guards stay in `src/lib/` ([src/lib/README.md](./src/lib/README.md)). Browser modules import types strictly via `lib/types.client.ts` (`import type`), keeping server Zod AST code out of the Vite entry bundle (`~66.7 kB` gzipped prod / `~70.6 kB` dev).
- **Typed Error Discipline:** Server domain failures throw typed subclasses of `AirAllyError` (`ValidationError`, `RateLimitError`, `SecurityViolationError`, `UpstreamError`, `LlmGroundingError` in `lib/errors.ts`), mapped centrally by `toHttpErrorResponse()` without exposing stack traces.
- **Deterministic First:** Exposure math (`impactEngine.ts`), India CPCB NAQI / US EPA AQI breakpoints, medical red-flag checks, and ₹0-first fallbacks (`buildRuleBasedPlan`) execute deterministically; LLMs only generate explanations grounded by `verifyNumericGrounding()`.
- **Quality Gates (`npm run check`):** Strict TypeScript (`noUnusedLocals`, `noUnusedParameters`, `noImplicitReturns`), ESLint 9 flat config (`no-explicit-any`, `no-non-null-assertion`, `jsx-a11y/recommended`, React Hooks, size/complexity warnings), Prettier formatting, and all 20 Vitest suites (`tests/helpers/` for shared server harnesses and household/hourly fixtures).

---

## 📄 Attributions

- Air quality & weather data: [Open-Meteo](https://open-meteo.com) & [OpenAQ](https://openaq.org)
- Map tiles: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors · CARTO Voyager fallback
- WHO 2021 PM2.5 guideline: 15 µg/m³/day global air quality guideline
- India CPCB NAQI: Piecewise linear index per CPCB Gazette notification
- GenAI providers (optional): [Google Gemini API](https://ai.google.dev) · [Anthropic Claude](https://www.anthropic.com)
