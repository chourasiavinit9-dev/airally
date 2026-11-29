# AirAlly Telemetry Widgets (`src/components/widgets/`)

Glanceable, pure presentational telemetry widgets built strictly with SVG + CSS tokens (`src/styles/tokens.css`) and wired to AirAlly's deterministic calculation engines. **No widget fetches network data itself.**

## Shared Architecture & Accessibility Contract

All widgets render inside `WidgetFrame` (`WidgetFrame.tsx`), guaranteeing:

- **Semantic Landmarks**: `role="region"` paired with a unique `aria-labelledby` heading.
- **Stable Skeletons**: Fixed `min-height` during `status="loading"` so layout never shifts.
- **Complete State Matrix**: `ready`, `loading`, `empty`, `error` (with optional `onRetry`), plus `isStale` badge when readings are older than 20 minutes.
- **Size Variants**: `compact`, `standard`, and `expanded` (opened in `ExpandedWidgetDialog` with focus trap, `Escape` to close, and focus restoration).
- **Non-Colour-Only Encoding**: Every AQI category, exposure source, and heatmap level pairs colour with an icon/symbol, text label, and SVG pattern/shape.
- **Motion Safety**: `usePrefersReducedMotion()` + `@media (prefers-reduced-motion: reduce)` disable pulses, transitions, and per-second countdown ticking.
- **Contrast**: Supports Default Telemetry Dark (`#070B11`), WCAG AA Light (`.telemetry-light`), and WCAG AAA High-Contrast (`.telemetry-high-contrast` / `.high-contrast`).
- **Tap Targets**: All interactive buttons enforce a minimum `44px` height/hit area.

---

## Widget Catalog

| Widget                     | Props                                                                                                                                                                                                | Supported States                                                                                                         | Deterministic Data Source                                                                                                                                 |
| :------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`AirTimelineWidget`**    | `hourly`, `memberProfile`, `onMemberProfileChange`, `activeAlertsCount`, `bestWindow`, `worstWindow`, `schoolRunHour`, `now?`, `status?`, `isStale?`, `size?`, `onExpand?`                           | `ready`, `loading`, `empty`, `error`, `stale`, `safe_now` / `upcoming` / `none_today` countdowns                         | `src/lib/aqi.ts` (`build24hTimelineSegments`, `computeSafeWindowCountdown`) from Open-Meteo / Demo hourly series                                          |
| **`AirStatusWidget`**      | `pm25`, `aqi`, `level`, `updatedAtIso`, `sourceName`, `nearestStationLabel?`, `isDemo`, `actionsNeededCount`, `memberProfile?`, `onOpenActions`, `now?`, `status?`, `isStale?`, `size?`, `onExpand?` | `ready`, `loading`, `empty`, `error`, `stale`, `LIVE` vs `DEMO`, hazard stripe header **only** on `severe` / `hazardous` | `src/lib/aqi.ts` (`getStatusHeadline`, `CATEGORY_META`) + `src/lib/planner.ts` (`getPrioritizedActions`)                                                  |
| **`ExposureBudgetWidget`** | `breakdown`, `onOpenAssumptions`, `status?`, `isStale?`, `size?`, `onExpand?`                                                                                                                        | `ready`, `loading`, `empty`, `error`, `stale`, zero-exposure state                                                       | `src/lib/impactEngine.ts` (`calculateExposureBudgetBreakdown`) + `WHO_24H_PM25_GUIDELINE` in `src/lib/assumptions.ts` (`15 × 24 = 360 µg/m³-h`, verified) |
| **`DayPlannerWidget`**     | `blocks`, `now?`, `defaultView?` (`timeline` \| `list`), `status?`, `isStale?`, `size?`, `onExpand?`                                                                                                 | `ready`, `loading`, `empty`, `error`, `stale`, horizontal timeline + accessible list-view fallback                       | `src/lib/planner.ts` (`buildDailyPlannerBlocks`, `resolveNonOverlappingBlocks`, `getPlayheadPercent`)                                                     |
| **`StreakBalanceWidget`**  | `summary`, `status?`, `isStale?`, `size?`, `onExpand?`                                                                                                                                               | `ready`, `loading`, `empty`, `error`, empty-history zero-state, lazy-loaded heatmap & radar (`React.lazy` + `Suspense`)  | `src/lib/habits.ts` (`computeHabitSummary`, Zod-validated `localStorage` log; radar scores strictly in `[0, 1]`)                                          |

## Responsive Bento Order (`TelemetryBentoGrid.tsx`)

- **Mobile (`< 768px`, single column)**: Safety-first order — `AirStatusWidget` → `AirTimelineWidget` → `DayPlannerWidget` → `ExposureBudgetWidget` → `StreakBalanceWidget`.
- **Tablet (`md`)**: 2-column grid.
- **Desktop (`lg`)**: 12-column bento (3 cards top row, 2 wide cards bottom row).
