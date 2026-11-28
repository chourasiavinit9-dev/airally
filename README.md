# AirAlly — GenAI Winter Smog Decision Engine

> **Hack2skill / Prompt Wars Submission.** A production-grade, GenAI-powered decision engine that turns live air-quality data, weather inversions, household routines, and room photos into timed ₹0-first daily protection plans, verifiable impact receipts, and community emissions tracking — with zero-cost deterministic offline fallback.

---

## 🔗 Quick Links

| Resource | Details |
| :--- | :--- |
| **GitHub Repository** | https://github.com/chourasiavinit9-dev/airally (Public · Single branch `main` · `< 3 MB`) |
| **Live Deployment** | https://airally-production.up.railway.app (Railway · Docker production build) |
| **Architecture Spec** | [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) |

---

## 🏭 Chosen Vertical

**Urban Air Pollution & Winter Smog Resilience for Families.**

Target persona: a working parent in a smog-hit Indian city (Asansol, Bankura, Kolkata, Delhi NCR) with school-going children and an elderly parent — limited budget, limited time, needing **actionable, hour-by-hour guidance** calibrated to **India CPCB NAQI** (with one-tap US EPA AQI toggle), not just raw pollution charts.

---

## 🧠 Approach and Logic

> **Core rule: Math in code, language in the LLM.**
> Every exposure range, WHO guideline ratio, India CPCB NAQI / US EPA AQI index, room risk score, and community emission is calculated deterministically in `src/lib/impactEngine.ts`. LLMs explain and personalise tool outputs — never invent numbers.

```mermaid
flowchart TD
    A["Household Profile & Location\n(GPS / City Search · members · commute)"] --> B["Zero-Trust Input Guard & Security Gate\n(guardFreeText · rate limiters · Zod)"]
    B --> C["LruCache (O(1) + FNV-1a) + Request Coalescing"]
    C --> D1["Open-Meteo CAMS & Weather\n(local utc_offset · live PM2.5)"]
    C --> D2["OpenAQ v3 Ground Stations\n(25 km radius · ≤3h freshness gate)"]
    D1 & D2 --> E["Deterministic Decision Engines"]
    E --> E1["Plan Engine\n(₹0-first · vulnerable overrides)"]
    E --> E2["Impact Receipt\nµg/m³-hours low/mid/high"]
    E --> E3["Route/What-If Simulator\n(exposure · CO₂ · cost · time)"]
    E --> E4["Community Dual Ledger\n(PM2.5 g · CO₂ kg · k≥5 privacy)"]
    E1 & E2 & E3 & E4 --> F["Unified LLM Selector (Anthropic / Gemini → Rule-Based)"]
    F --> F1["Numeric Grounding Guard & JSON Normalizer"]
    F1 --> G["React PWA (India NAQI / US AQI · EN / HI / BN · Offline)"]
```

**Five design principles:**

1. **India-first clarity.** Displays **India CPCB NAQI** (`Good`, `Satisfactory`, `Moderate`, `Poor`, `Very Poor`, `Severe`) by default with a live `IN AQI | US AQI` toolbar toggle across widgets, gauges, maps, and CSV exports.
2. **Freshness-gated live data.** Nearby active OpenAQ CPCB stations appear on the map, while a strict 3-hour recency gate (`isStationFreshForLiveCurrent`) prevents stale 9-hour-old morning peaks from overriding real-time Open-Meteo readings.
3. **Rules first, LLM second.** Deterministic TypeScript handles all safety overrides and exposure math. When `ANTHROPIC_API_KEY` or `GEMINI_API_KEY` (with matching model env var) is configured via `lib/llm/provider.ts`, tool-use plans and grounded explanations pass `verifyNumericGrounding` before reaching the user.
4. **Equity by default.** Zero-cost (`₹0`) actions come first; paid upgrades stay collapsed under "Later, when you can".
5. **Honest uncertainty & clear Demo Mode.** Every estimate reports a `low/mid/high` range, unverified constants are flagged `"Illustrative"`, and Demo Simulation shows an unmistakable banner with a one-click return to live readings.

---

## ⚙️ How the Solution Works

| Step | What Happens |
| ---: | :--- |
| **1** | User shares GPS or searches their city → server runs `guardFreeText()` + Zod validation, then fetches Open-Meteo live PM2.5/weather and active OpenAQ v3 stations (O(1) `LruCache` + `withCoalescing` stampede prevention). |
| **2** | Local timezone hour is derived from Open-Meteo `utc_offset_seconds` (unaffected by UTC server clocks), and PM2.5 converts cleanly to **India CPCB NAQI** (`pm25ToIndiaAqi`) and **US EPA AQI** (`pm25ToUsAqi`). |
| **3** | `calculateExposureReceipt()` computes 24-hour baseline vs. planned µg/m³-hour ranges against the **WHO 2021 15 µg/m³** guideline. |
| **4** | `generateSmartDailyPlan()` passes sanitized household context through `lib/llm/provider.ts` (`anthropic` or `gemini` tool-use: `get_air_quality`, `get_forecast`, `calc_exposure`, `get_hacks`) → `verifyNumericGrounding()` → Zod schema validation (with deterministic `buildRuleBasedPlan` fallback). |
| **5** | React PWA renders the Telemetry Bento dashboard, Daily Plan, Clean-Air Route Planner, Live Map, School Mode Brief (EN/HI/BN), and Room Photo Auditor (`multer` RAM-only + magic-byte validation). |
| **6** | Community Dual Ledger tracks household pledges with `k >= 5` privacy suppression. |

---

## 🚀 Quick Start

```bash
npm install
npm run dev        # Express + Vite on http://localhost:3000
npm test           # All automated test suites offline in < 2s
npm run build      # Production PWA build
npm run typecheck  # tsc --noEmit (strict: true, noUnusedLocals: true, 0 errors)
```

### Environment Variables (`.env.example`)

| Variable | Required | Purpose |
| :--- | :---: | :--- |
| `LLM_PROVIDER` | Optional | `anthropic` \| `gemini` \| `none`. Unset prefers `anthropic` when both keys exist. |
| `ANTHROPIC_API_KEY` | Optional | Enables Anthropic Messages API across Plan, Room Vision, and Ask assistant. |
| `ANTHROPIC_MODEL` | With Anthropic | Model ID used for Anthropic calls (never hardcoded in source). |
| `GEMINI_API_KEY` | Optional | Enables Google Gemini API across Plan, Room Vision, and Ask assistant. |
| `GEMINI_MODEL` | With Gemini | Model ID used for Gemini calls (never hardcoded in source). |
| `OPENAQ_API_KEY` | Optional | Free OpenAQ v3 key for CPCB/DPCC/WBPCB station readings within 25 km. |
| `OPENROUTESERVICE_API_KEY` | Optional | Live route distance calculation for commute trade-offs. |
| `DEMO_MODE` | Optional | `true` forces seeded Asansol severe-smog demo dataset. |
| `TRUST_PROXY_HOPS` | Optional | Set `1` behind reverse proxies (Railway/Cloud Run) for accurate IP rate limiting. |
| `APP_URL` | Optional | Public URL embedded in QR shares. |

### Where GenAI Is Used

| Feature | What the model does | What the code guarantees (grounding, validation, fallback) | Behaviour with no key | Required env vars | Privacy & storage | Known limits |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Plan Explainer** (`/api/plan`) | Calls weather/AQI/exposure/hacks tools and rewrites deterministic plan explanations in short EN/HI/BN sentences. | Requires `get_air_quality`, `get_forecast`, `calc_exposure` calls first; Zod-validates JSON; rejects hallucinated AQI/PM2.5/weather numbers (incl. Devanagari/Bengali digits); 15s timeout + 1 retry; falls back to `buildRuleBasedPlan`. | Runs full deterministic `buildRuleBasedPlan()` using live/demo numbers + `hacks.json`; UI tags plan `"Rule-based"`. | `LLM_PROVIDER`, `ANTHROPIC_API_KEY` + `ANTHROPIC_MODEL`, or `GEMINI_API_KEY` + `GEMINI_MODEL` | API keys remain server-side only; household profile sent per request and cached in RAM LRU (no chat logs saved). | Only active when key + matching model env var are configured; fallback phrasing is less varied. |
| **Room Vision** (`/api/room-audit`) | Inspects JPEG/PNG buffer and suggests visible room features affecting indoor air. | Strict `data/room_features.json` allowlist filtering; rejects ungrounded numeric claims; code computes 1–10 risk score and maps fixes from `hacks.json`; 15s timeout + 1 retry. | Falls back to curated demo hotspot profile (`demo-vision`), showing `"DEMO · Rule-based"`. | Same as above | Uploaded photos stay strictly in RAM (`multer.memoryStorage()`), checked via magic bytes, and zeroed in `finally` — never stored on disk. | No pixel coordinates claimed for real uploads; relies on user camera angle/lighting. |
| **Ask Assistant** (`/api/assistant`) | Answers user questions from live snapshot, today's plan, TF-IDF top-3 guidance, and top-2 hacks in EN/HI/BN. | Deterministic EN/HI/BN clinical red-flag safety gate skips LLM; prompt-injection guard isolates user text as data; Zod-validates `{answer, why, guidanceIds}`; checks cited citations & numbers; falls back to retrieval templates on error/timeout. | Answers deterministically using templates + TF-IDF over `data/guidance.json` & `data/hacks.json`; works offline from cached guidance. | Same as above | Chat messages live in React client memory only and are never persisted to disk, DB, or repo logs; `/api/ai-status` never leaks keys or model names. | Capped to supplied local context; off-topic questions return `"I don't have that information"`. |

> **Recommended Free & Deployable Configuration (Hack2skill Ready):**
> Leave keys empty (`LLM_PROVIDER=none`) for 100% free zero-key deployment (Open-Meteo live AQI/weather + rule-based daily plans + TF-IDF WHO/EPA/CPCB guidance), **or** set `GEMINI_API_KEY` + `GEMINI_MODEL` (Google AI Studio free tier; Anthropic requires paid billing credits).
>
> **Testing locally with a real API key:**
> ```bash
> cp .env.example .env
> # Add GEMINI_API_KEY=... & GEMINI_MODEL=... (or ANTHROPIC_API_KEY=... & ANTHROPIC_MODEL=...) to .env
> npm run dev
> # Verify status (never prints secrets): curl -s http://localhost:3000/api/ai-status
> ```
>
> **Localization notice:** Hindi and Bengali strings are machine-drafted and need native-speaker review (see `src/i18n/_meta.json`).

---

## 📐 Assumptions Made

- **Area-level modelling vs sensors:** When no OpenAQ CPCB station has updated within the past 3 hours, Open-Meteo CAMS coarse-grid `current.pm2_5` provides live hourly continuity; street-level hotspots near traffic or open burning can exceed grid averages.
- **Instant concentration → AQI mapping:** UI displays instant hourly/latest PM2.5 mapped through official CPCB NAQI and US EPA breakpoints for real-time actionability rather than waiting for 24-hour rolling laboratory averages.
- **Exposure factors:** Building infiltration, N95 mask penetration, and community action coefficients are composite planning ranges marked `verified: false` ("Illustrative") in `src/lib/assumptions.ts` and visible in-app.
- **WHO 2021 guideline:** 15 µg/m³ 24-hour PM2.5 baseline (`verified: true`).
- **Cigarette equivalent:** Communication aid only (`avoided µg/m³·h ÷ 528`, `verified: false`); not medical guidance.
- **Privacy (`k >= 5`):** Community pledge metrics suppress neighborhood counts whenever fewer than 5 households participate.
- **Disclaimer:** Not medical advice; seek clinical care immediately for breathlessness, chest pain, or severe wheeze.

---

## 🏆 Evaluation Focus Areas

| Tier | Category | Implementation Highlights |
| :---: | :--- | :--- |
| 🔴 HIGH | **Problem Statement Alignment** | Tailored for Indian winter smog households (₹0-first equity, India CPCB NAQI default, School Mode in EN/HI/BN, thermal inversion windows, WHO 2021 baseline). |
| 🔴 HIGH | **Code Quality** | `strict: true`, `noImplicitAny: true`, `noUnusedLocals: true`, `noUnusedParameters: true` (`0` errors on `tsc --noEmit`); 0 explicit `any`; typed `AirAllyError` hierarchy; modular `lib/ → src/lib/ → src/components/`. |
| 🔴 HIGH | **Security & Safety** | Zero-trust `guardFreeText` on `/api/plan` & `/api/geocode` (XSS, prompt injection, phishing, entropy); HTML escaping on Leaflet map popups; JPEG/PNG magic-byte verification + RAM buffer zeroing; production CSP; server-only API keys. |
| 🟡 MEDIUM | **Efficiency & Resource Usage** | O(1) doubly-linked `LruCache` backing upstream and plan caches; FNV-1a 32-bit `makeCacheKey`; `withCoalescing` stampede prevention across AQ, stations, geocoding, and plan generation; 5s upstream timeout + 1 retry. |
| 🟡 MEDIUM | **Testing & Verification** | **16 automated Vitest suites (259 tests)** finishing in `< 2s`, covering exposure math, CPCB NAQI / OpenAQ freshness, provider selection & fallback, localized numeric grounding, assistant safety gates, live XSS/prompt-injection integration, cache LRU/coalescing, and React components. |
| 🟢 LOW | **Accessibility & Polish** | Mathematical WCAG 2.1 AA contrast suite; dual-cue badges (colour + icon + text + SVG patterns); ARIA landmarks & `aria-live`; `≥ 44px` tap targets; Light / High-Contrast / Dark themes; offline PWA. |

---

## 🛡️ Security Details

- API keys live strictly in server environment variables and are never bundled into `dist/`.
- Every query/body passes Zod schema validation + `guardFreeText()` (`lib/inputGuard.ts`), throwing `SecurityViolationError` (HTTP `400`) on `<script>`, event handlers, prompt injections, or phishing indicators.
- Dual burst (`5 req/3s`) and sliding-window (`10 req/min`) rate limiting protects AI endpoints, alongside a `100 KB` JSON payload ceiling and global `120 req/min` guard.
- Uploaded room photos (`<= 5 MB`) stay in RAM (`multer.memoryStorage()`), are checked by magic bytes (`detectImageType`), and are zeroed out in `finally`.

---

## 🧪 Testing Suites (`npm test`)

| Suite | Coverage |
| :--- | :--- |
| `impactEngine.test.ts` | Exposure receipt calculation, cigarette aid, community dual ledger math |
| `exposure.test.ts` | PM2.5 → US AQI, schedule building, boundary edge cases |
| `grounding-and-audit.test.ts` | LLM numeric grounding, room allowlist, India CPCB NAQI & 3h OpenAQ freshness gates |
| `server.test.ts` | API validation, headers, rate limiting, live XSS & prompt-injection `SecurityViolationError` HTTP 400 checks |
| `efficiency-cache.test.ts` | FNV-1a hashing, O(1) `LruCache` eviction & TTL, `withCoalescing` stampede prevention |
| `security-attacks.test.ts` | XSS vectors, prompt injection, phishing heuristics, malware magic bytes, domain errors |
| `accessibility-contrast.test.ts` | Mathematical WCAG 2.1 AA contrast ratios & AQI status badge contrast |
| `validators.test.ts` | Strict Zod schemas across profiles, plans, coordinates |
| `rate-limit.test.ts` | Burst + sliding-window IP throttling |
| `route-factory.test.ts` | Route resilience, oversized body blocking, error shapes |
| `additionalFeatures.test.tsx` | Route simulator, ₹0 mode, School Mode, voice availability, offline cache, k-anonymity |
| `telemetryWidgets.test.tsx` | Telemetry Bento widgets, reduced motion, India NAQI / US AQI switching |
| `i18n-parity.test.ts` | EN/HI/BN translation key parity, `t()` EN fallback, locale Intl formatting |
| `conversationReducer.test.ts` | Chat thread state machine, interim transcripts, speech error mapping |
| `genai-provider-and-assistant.test.ts` | Provider selection, 15s timeout/retry fallback, EN/HI/BN digit grounding, assistant red-flag/injection gates, `/api/ai-status` & `/api/assistant` 429 |
| `genai-provider-and-components.test.tsx` | `AiStatusChip` ("AI on"/"AI off"), `"Explained by AI"`/`"Rule-based"` tag, `VoiceChatView` mic hiding & Why panel toggle |

---

## 📄 Attributions

- Air quality & weather data: [Open-Meteo](https://open-meteo.com) & [OpenAQ](https://openaq.org)
- Map tiles: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors
