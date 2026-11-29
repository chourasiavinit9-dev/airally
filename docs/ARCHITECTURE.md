# AirAlly Architecture & Methodology

## System Layers

1. **Client SPA / PWA (`src/`)**
   - Stateless presentation components (`DailyPlanView`, `TelemetryBentoGrid`, `RoutePlannerView`, `LiveMapView`, `RoomAuditorView`, `CommunityLedgerView`, `SchoolModeModal`, `VoiceChatView`).
   - Deterministic exposure, route scenario, habit, and CPCB/US AQI math engines under `src/lib/` and `src/utils/aqiUi.ts`.
   - Offline-first service worker (`vite-plugin-pwa`) + location-keyed `localStorage` snapshot cache (`src/lib/offlineCache.ts`).
   - `AiStatusChip` in header: shows `"AI on (Gemini)"` / `"AI off (rule-based)"` based on `/api/ai-status` with explanatory tooltip.
   - `VoiceChatView` ("Ask" assistant): typed message thread (`role="log"`, `aria-live="polite"`), 4 profile-adapted suggestion chips, LIVE/DEMO badge per reply, collapsible "Why I recommend this" sources panel, Web Speech API mic (hidden when unsupported), Read-aloud, offline guidance fallback.

2. **Express Security & API Gateway (`server.ts`, `server/security.ts`)**
   - Production CSP headers (`X-Content-Type-Options: nosniff`, strict `Referrer-Policy`, `Permissions-Policy`, `x-powered-by` disabled, `img-src` including OSM + CARTO tile CDNs).
   - Dual-layer rate limiting: global `120 req/min` + burst (`5 req/3s`) & sliding window (`10 req/min`) on LLM/AI routes.
   - Zero-trust input sanitization via `guardFreeText` (`lib/inputGuard.ts`) rejecting XSS, prompt-injection, and phishing payloads before entering any prompt or query.
   - Typed `AirAllyError` hierarchy (`lib/errors.ts`) mapping `SecurityViolationError`, `ValidationError`, `RateLimitError`, `UpstreamError`, and `LlmGroundingError` cleanly to HTTP status codes without leaking stack traces.
   - RAM-only `multer` uploads (`<= 5 MB`), JPEG/PNG magic-byte signature verification, and `finally`-block buffer zeroing.
   - `GET /api/ai-status` — env presence check only; never reveals key values or model names.
   - `POST /api/assistant` — Zod-validated (1-500 chars, 6-turn history), rate-limited, safety-gated.

3. **Data, Caching & Coalescing (`lib/cache.ts`, `lib/lruCache.ts`, `lib/hash.ts`, `lib/data-tools.ts`)**
   - `React.lazy()` code-splitting across 7 secondary views & 2 modals keeps the initial entry chunk lean (`~66.7 kB` gzipped production / `~70.6 kB` dev), deferring Leaflet (`~43 kB` gzipped) and room assets until needed; skip-to-content link & semantic landmarks included.
   - O(1) doubly-linked-list `LruCache` with per-entry TTL (`500` items for upstream AQ/geocode data; `100` items for generated daily plans; `100` items for `/api/assistant`).
   - 32-bit FNV-1a deterministic cache key hashing (`makeCacheKey`) — microsecond latency, no crypto.subtle overhead.
   - Promise coalescing (`withCoalescing`) preventing thundering-herd upstream/AI calls on concurrent identical requests across upstream AQ/stations/geocode, plan generation, and `/api/assistant`.
   - **Freshness & Accuracy Policy:** Active OpenAQ v3 sensors (`<= 24h`) are discovered for map stations, while a `<= 3h` recency gate prevents lagging CPCB/OpenAQ sync feeds from overriding real-time Open-Meteo `current.pm2_5` measurements. Local timezone hour selection uses Open-Meteo `utc_offset_seconds` so server UTC clocks never skew IST hour selection.

4. **AI Planning, Vision & Assistant (`lib/llm/provider.ts`, `lib/plan-engine.ts`, `lib/room-auditor.ts`, `lib/assistant.ts`, `lib/retrieval.ts`, `lib/prompts/system.ts`)**
   - **Math in code, prose in LLM:** All µg/m³-hour doses, WHO 2021 multiples, India CPCB NAQI / US EPA AQI conversions, and risk scores are deterministic TypeScript.
   - Mandatory tool-use verification (`get_air_quality`, `get_forecast`, `calc_exposure`, `get_hacks`) + localized numeric grounding guard (`verifyNumericGrounding` supporting English, Hindi, and Bengali digits) before any LLM plan or assistant answer reaches the user.
   - Unified server provider selector (`LLM_PROVIDER = "anthropic" | "gemini" | "none"`, preferring Anthropic when both keys exist, model names strictly from `ANTHROPIC_MODEL` / `GEMINI_MODEL`), `15 s` AbortController timeout + `1` retry, falling back cleanly to deterministic engines (`buildRuleBasedPlan`, `demo-vision`, TF-IDF retrieval).
   - **Safety-Gated Assistant (`lib/assistant.ts`):** Deterministic EN/HI/BN red-flag gate checks for breathlessness/chest pain/blue lips before the LLM runs. Prompt-injection refusal, unsupported-question boundary. TF-IDF retrieval from `data/guidance.json` (WHO/CPCB verified entries). LLM grounding check after generation.
   - **TF-IDF Retriever (`lib/retrieval.ts`):** Dependency-free, multilingual (EN/HI/BN cross-lingual bridges), scores `data/guidance.json` and `data/hacks.json` for semantic relevance without an embedding API.

5. **Internationalization (`src/i18n/`)**
   - Typed `t(key, params?)` function with English fallback per missing key (logged in development, shown as small "EN" badge).
   - EN / HI / BN key-parity test (`i18n-parity.test.ts`) fails on any divergence.
   - `Intl.NumberFormat` with `en-IN` / `hi-IN` / `bn-IN` locales. `Intl.PluralRules` for plurals.
   - On language change: `document.documentElement.lang` updated, Noto Sans Devanagari (HI) or Noto Sans Bengali (BN) font-family prepended, choice persisted to `localStorage`.
   - Machine-drafted HI/BN strings listed in `src/i18n/_meta.json` with `reviewed: false`.

## End-to-End Data-Flow Diagram

```mermaid
flowchart LR
    subgraph Client["Browser React PWA (src/)"]
        UI["Telemetry Bento, Plan, Map, Room, Ask"]
        ClientMath["src/lib/impactEngine.ts & aqi.ts"]
        Offline["Service Worker + offlineCache.ts"]
        Schemas["src/lib/clientSchemas.ts\n(fetchValidatedJson)"]
    end

    subgraph Gateway["Express Security Gateway (server.ts, server/)"]
        CSP["securityHeaders & CSP"]
        Rate["Rate Limiters\n(120/min global, burst/sliding AI)"]
        Validate["Zod Body/Query + guardFreeText()"]
        Multer["RAM-only Upload (<=5 MB, magic bytes)"]
    end

    subgraph ServerCore["Server Engines & Cache (lib/)"]
        Cache["O(1) LruCache + FNV-1a + withCoalescing"]
        Data["data-tools.ts\n(Open-Meteo, OpenAQ 3h gate, Nominatim)"]
        Engines["plan-engine.ts, assistant.ts, room-auditor.ts"]
        LLM["llm/provider.ts (Anthropic / Gemini / none)"]
        Ground["verifyNumericGrounding (EN/HI/BN)"]
    end

    UI --> Schemas --> Rate --> Validate
    UI -. offline fallback .-> Offline
    UI --> ClientMath
    CSP -. wraps responses .-> UI
    Validate --> Cache --> Data
    Validate --> Multer --> Engines
    Data --> Engines
    Engines --> LLM --> Ground --> Schemas
    Engines -- rule-based fallback --> Schemas
```

## AQI Standards Supported

- **India CPCB NAQI (default):** Piecewise linear PM2.5 sub-index breakpoints (`0–30 → 0–50 Good`, `31–60 → 51–100 Satisfactory`, `61–90 → 101–200 Moderate`, `91–120 → 201–300 Poor`, `121–250 → 301–400 Very Poor`, `> 250 → 401–500 Severe`).
- **US EPA AQI (toggleable via `IN AQI | US AQI`):** Updated 2024 EPA breakpoints computed consistently from PM2.5 (`pm25ToUsAqi`).

## Test Suite Architecture

| Suite                                    | Category                                                 | Count   |
| :--------------------------------------- | :------------------------------------------------------- | :------ |
| `validators.test.ts`                     | Zod schema validation, boundary edge cases               | 36      |
| `security-attacks.test.ts`               | XSS, prompt injection, phishing, malware bytes           | 35      |
| `genai-provider-and-assistant.test.ts`   | Provider, timeout, red-flag, injection, cache            | 26      |
| `route-factory.test.ts`                  | API route resilience, oversized body                     | 24      |
| `conversationReducer.test.ts`            | Chat state machine                                       | 22      |
| `domain-errors.test.ts`                  | Typed error hierarchy, discriminated catch               | 22      |
| `efficiency-cache.test.ts`               | FNV-1a, LRU O(1), coalescing                             | 19      |
| `accessibility-contrast.test.ts`         | WCAG 2.1 AA mathematical contrast                        | 14      |
| `server.test.ts`                         | HTTP integration, security headers, XSS 400              | 14      |
| `additionalFeatures.test.tsx`            | Route sim, school mode, k-anonymity                      | 12      |
| `i18n-parity.test.ts`                    | EN/HI/BN key parity, fallback, Intl                      | 12      |
| `rate-limit.test.ts`                     | Burst + sliding-window IP throttling                     | 11      |
| `telemetryWidgets.test.tsx`              | Bento widgets, radar/heatmap                             | 11      |
| `grounding-and-audit.test.ts`            | Numeric grounding, NAQI, freshness gate                  | 10      |
| `impactEngine.test.ts`                   | Exposure receipt, cigarette aid, ledger                  | 7       |
| `client-schemas-contract.test.ts`        | Client validation contracts vs live Express responses    | 9       |
| `exposure.test.ts`                       | PM2.5→AQI, schedule building                             | 4       |
| `genai-provider-and-components.test.tsx` | AI chip, badge, voice chat, LiveMapView lifecycle        | 4       |
| `differential-baseline.test.ts`          | PM2.5 sweep & HTTP route parity vs `e18f73e`             | 3       |
| `differential-engine-habits.test.ts`     | `impactEngine` & `habits` differential grid vs `e18f73e` | 3       |
| **Total**                                | **20 suites**                                            | **298** |

## Security Threat Model

| Threat                  | Mitigation                                                                                                                                |
| :---------------------- | :---------------------------------------------------------------------------------------------------------------------------------------- |
| XSS via plan/chat input | `guardFreeText` strips `<script>`, `<iframe>`, `javascript:`, event handlers; `encodeHtml` on Leaflet popup strings                       |
| Prompt injection        | Keyword gate (`JAILBREAK`, `IGNORE PREVIOUS`, `ACT AS`) + `<household_data>` / `<user_note>` XML framing separates data from instructions |
| Phishing / extortion    | Heuristics: crypto/UPI demand patterns, `bit.ly`/`tinyurl` shortlinks, "digital arrest" scam phrases                                      |
| Malware upload          | JPEG `FFD8FF` / PNG `89504E47` magic-byte verification; RAM-only buffer; `finally`-zeroing                                                |
| DDoS / rate abuse       | Dual limits: burst `5 req/3s` + sliding-window `10 req/min` on AI routes; `100 KB` body ceiling; global `120 req/min`                     |
| Key exposure            | API keys in server env only; `/api/ai-status` returns `enabled` boolean, never key values or model names                                  |
| Number hallucination    | `verifyNumericGrounding()` rejects any LLM response containing AQI/PM2.5 values not in the supplied data (tolerance ±1.1)                 |
