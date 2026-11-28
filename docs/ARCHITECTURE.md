# AirAlly Architecture & Methodology

## System Layers

1. **Client SPA / PWA (`src/`)**
   - Stateless presentation components (`DailyPlanView`, `TelemetryBentoGrid`, `RoutePlannerView`, `LiveMapView`, `RoomAuditorView`, `CommunityLedgerView`, `SchoolModeModal`).
   - Deterministic exposure, route scenario, habit, and CPCB/US AQI math engines under `src/lib/` and `src/utils/aqiUi.ts`.
   - Offline-first service worker (`vite-plugin-pwa`) + location-keyed `localStorage` snapshot cache (`src/lib/offlineCache.ts`).

2. **Express Security & API Gateway (`server.ts`, `server/security.ts`)**
   - Production CSP headers (`X-Content-Type-Options: nosniff`, strict `Referrer-Policy`, `Permissions-Policy`, `x-powered-by` disabled).
   - Dual-layer rate limiting: global `120 req/min` + burst (`5 req/3s`) & sliding window (`10 req/min`) on LLM/AI routes.
   - Zero-trust input sanitization via `guardFreeText` (`lib/inputGuard.ts`) rejecting XSS, prompt-injection, and phishing payloads before entering any prompt or query.
   - Typed `AirAllyError` hierarchy (`lib/errors.ts`) mapping `SecurityViolationError`, `ValidationError`, `RateLimitError`, `UpstreamError`, and `LlmGroundingError` cleanly to HTTP status codes without leaking stack traces.
   - RAM-only `multer` uploads (`<= 5 MB`), JPEG/PNG magic-byte signature verification, and `finally`-block buffer zeroing.

3. **Data, Caching & Coalescing (`lib/cache.ts`, `lib/lruCache.ts`, `lib/hash.ts`, `lib/data-tools.ts`)**
   - O(1) doubly-linked-list `LruCache` with per-entry TTL (`500` items for upstream AQ/geocode data; `100` items for generated daily plans).
   - 32-bit FNV-1a deterministic cache key hashing (`makeCacheKey`).
   - Promise coalescing (`withCoalescing`) preventing thundering-herd upstream/AI calls on concurrent identical requests.
   - **Freshness & Accuracy Policy:** Active OpenAQ v3 sensors (`<= 24h`) are discovered for map stations, while a `<= 3h` recency gate prevents lagging CPCB/OpenAQ sync feeds from overriding real-time Open-Meteo `current.pm2_5` measurements. Local timezone hour selection uses Open-Meteo `utc_offset_seconds` so server UTC clocks never skew IST hour selection.

4. **AI Planning, Vision & Assistant Guard (`lib/llm/provider.ts`, `lib/plan-engine.ts`, `lib/room-auditor.ts`, `lib/assistant.ts`, `lib/prompts/system.ts`)**
   - **Math in code, prose in LLM:** All µg/m³-hour doses, WHO 2021 multiples, India CPCB NAQI / US EPA AQI conversions, and risk scores are deterministic TypeScript.
   - Mandatory tool-use verification (`get_air_quality`, `get_forecast`, `calc_exposure`, `get_hacks`) + localized numeric grounding guard (`verifyNumericGrounding` supporting English, Hindi, and Bengali digits) before any LLM plan or assistant answer reaches the user.
   - Unified server provider selector (`LLM_PROVIDER = "anthropic" | "gemini" | "none"`, preferring Anthropic when both keys exist, model names strictly from `ANTHROPIC_MODEL` / `GEMINI_MODEL`), `15 s` timeout + `1` retry, falling back cleanly to deterministic engines (`buildRuleBasedPlan`, `demo-vision`, TF-IDF retrieval).

## AQI Standards Supported

- **India CPCB NAQI (default):** Piecewise linear PM2.5 sub-index breakpoints (`0–30 → 0–50 Good`, `31–60 → 51–100 Satisfactory`, `61–90 → 101–200 Moderate`, `91–120 → 201–300 Poor`, `121–250 → 301–400 Very Poor`, `> 250 → 401–500 Severe`).
- **US EPA AQI (toggleable via `IN AQI | US AQI`):** Updated 2024 EPA breakpoints computed consistently from PM2.5 (`pm25ToUsAqi`).
