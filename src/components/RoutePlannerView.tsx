/**
 * Low-Emission Commute & School Run Planner comparing transport modes against hourly PM2.5,
 * highlighting safer windows for vulnerable household members.
 */
import React, { useMemo, useState } from 'react';
import { AlertOctagon, ArrowRight, Info, Sliders, Sparkles } from 'lucide-react';
import { hasSensitiveHouseholdMember } from '../../lib/constants.ts';
import type { AirQualitySnapshot, HouseholdProfile } from '../../lib/types.ts';
import {
  ALL_TRANSPORT_MODES,
  TRANSPORT_MODE_ASSUMPTIONS,
  type TransportMode,
} from '../lib/assumptions.ts';
import {
  computeWhatIfDelta,
  DEFAULT_SCENARIO_WEIGHTS,
  evaluateTripOption,
  evaluateTripScenarios,
  formatHour24,
  type CustomFareOverride,
  type ScenarioWeights,
} from '../lib/scenarios.ts';

interface RoutePlannerViewProps {
  profile: HouseholdProfile;
  airQuality: AirQualitySnapshot | null;
  noCostOnly: boolean;
  onOpenAssumptions: () => void;
}

function profileCommuteToMode(commute: HouseholdProfile['commuteMode']): TransportMode {
  if (commute === 'bike') return 'cycle';
  if (commute === 'walk') return 'walk';
  if (commute === 'two_wheeler') return 'two_wheeler';
  if (commute === 'bus') return 'bus';
  return 'car';
}

/** Renders the Low-Emission Commute & School Run Planner modal or section view. */
export const RoutePlannerView: React.FC<RoutePlannerViewProps> = ({
  profile,
  airQuality,
  noCostOnly,
  onOpenAssumptions,
}) => {
  const usualMode = profileCommuteToMode(profile.commuteMode);
  const [distanceKm, setDistanceKm] = useState<number>(6);
  const [departureHour, setDepartureHour] = useState<number>(profile.schoolRunHour ?? 8);
  const [selectedModes, setSelectedModes] = useState<TransportMode[]>([
    'walk',
    'cycle',
    'two_wheeler',
    'car',
    'bus',
    'metro',
    'carpool',
  ]);
  const [weights, setWeights] = useState<ScenarioWeights>(DEFAULT_SCENARIO_WEIGHTS);
  const [customFares, setCustomFares] = useState<
    Partial<Record<TransportMode, CustomFareOverride>>
  >({});
  const [showFares, setShowFares] = useState(false);

  // What-If simulator controls (live before/after comparison via the exact same engine)
  const [whatIfMode, setWhatIfMode] = useState<TransportMode>(noCostOnly ? 'walk' : 'metro');
  const [whatIfHour, setWhatIfHour] = useState<number>(airQuality?.bestWindow.startHour ?? 13);
  const [whatIfDistanceKm, setWhatIfDistanceKm] = useState<number>(6);

  const hasSensitiveMember = useMemo(
    () => hasSensitiveHouseholdMember(profile.members),
    [profile.members],
  );

  // Memoised so its stable reference doesn't invalidate the useMemo hooks below.
  const hourly = useMemo(() => airQuality?.hourly ?? [], [airQuality?.hourly]);

  const activeModes = useMemo(
    () =>
      noCostOnly
        ? selectedModes.filter((m) => TRANSPORT_MODE_ASSUMPTIONS[m].isZeroCostDefault)
        : selectedModes,
    [selectedModes, noCostOnly],
  );

  const evaluation = useMemo(
    () =>
      evaluateTripScenarios({
        distanceKm,
        departureHour,
        availableModes: activeModes,
        hourly,
        hasSensitiveMember,
        weights,
        customFares,
        noCostOnly,
      }),
    [
      distanceKm,
      departureHour,
      activeModes,
      hourly,
      hasSensitiveMember,
      weights,
      customFares,
      noCostOnly,
    ],
  );

  const effectiveWhatIfMode: TransportMode =
    noCostOnly && !TRANSPORT_MODE_ASSUMPTIONS[whatIfMode].isZeroCostDefault ? 'walk' : whatIfMode;

  const baselineTrip = useMemo(
    () =>
      evaluateTripOption({
        mode:
          noCostOnly && !TRANSPORT_MODE_ASSUMPTIONS[usualMode].isZeroCostDefault
            ? 'walk'
            : usualMode,
        distanceKm,
        departureHour,
        hourly,
        customFare: customFares[usualMode],
      }),
    [usualMode, distanceKm, departureHour, hourly, customFares, noCostOnly],
  );

  const whatIfTrip = useMemo(
    () =>
      evaluateTripOption({
        mode: effectiveWhatIfMode,
        distanceKm: whatIfDistanceKm,
        departureHour: whatIfHour,
        hourly,
        customFare: customFares[effectiveWhatIfMode],
      }),
    [effectiveWhatIfMode, whatIfDistanceKm, whatIfHour, hourly, customFares],
  );

  const whatIfDelta = useMemo(
    () => computeWhatIfDelta(baselineTrip, whatIfTrip),
    [baselineTrip, whatIfTrip],
  );

  const toggleMode = (mode: TransportMode) => {
    setSelectedModes((prev) =>
      prev.includes(mode)
        ? prev.length > 1
          ? prev.filter((m) => m !== mode)
          : prev
        : [...prev, mode],
    );
  };

  return (
    <div className="retro-editorial-scope space-y-6">
      <div className="retro-card p-5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b-[1.5px] border-[var(--retro-border)]">
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--retro-ink)]">
            Clean-Air Route Planner &amp; What-If Simulator
          </h1>
          {noCostOnly && <span className="retro-highlight-bar text-xs">₹0 No-Cost Mode ON</span>}
        </div>
        <p className="text-xs sm:text-sm text-[var(--retro-ink-soft)] leading-relaxed">
          Compare modes and departure times across PM2.5 exposure, CO₂ &amp; PM2.5 emissions,
          door-to-door time, and cost as honest low–high ranges.
        </p>
      </div>

      {/* SAFETY OVERRIDE BANNER (Shown BEFORE optimizing anything else for sensitive members in hazardous hours) */}
      {evaluation.safetyOverride.active && (
        <section
          role="alert"
          data-testid="route-safety-override"
          className="rounded-[20px] border-2 border-[#111111] dark:border-red-400 bg-red-100 dark:bg-red-950/80 shadow-[0_4px_0_#111111] p-4 sm:p-5 space-y-2"
        >
          <div className="flex items-start gap-3">
            <span className="w-8 h-8 rounded-full border-[1.5px] border-[#111111] bg-red-600 text-white flex items-center justify-center shrink-0 mt-0.5">
              <AlertOctagon className="w-4 h-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-red-900 dark:text-red-200">
                Safety Override: {evaluation.safetyOverride.headline}
              </h2>
              <ul className="mt-1.5 space-y-1 text-xs sm:text-sm text-[#111111] dark:text-red-100 list-disc pl-5">
                {evaluation.safetyOverride.recommendations.map((rec, idx) => (
                  <li key={idx}>{rec}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* TRIP INPUTS + TRANSPARENT WEIGHT CONTROLS */}
      <section className="retro-card p-5 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label
              htmlFor="trip-distance-km"
              className="retro-display block text-xs font-extrabold uppercase tracking-wide text-[var(--retro-ink)] mb-1.5"
            >
              Trip Distance (km)
            </label>
            <input
              id="trip-distance-km"
              type="number"
              min={0}
              max={100}
              step={0.5}
              value={distanceKm}
              onChange={(e) => {
                const v = Math.max(0, Number(e.target.value) || 0);
                setDistanceKm(v);
                setWhatIfDistanceKm(v);
              }}
              className="w-full min-h-[44px] px-3 font-mono-tabular text-sm font-bold"
            />
          </div>

          <div>
            <label
              htmlFor="trip-departure-hour"
              className="retro-display block text-xs font-extrabold uppercase tracking-wide text-[var(--retro-ink)] mb-1.5"
            >
              Usual Departure Hour
            </label>
            <select
              id="trip-departure-hour"
              value={departureHour}
              onChange={(e) => setDepartureHour(Number(e.target.value))}
              className="w-full min-h-[44px] px-3 font-mono-tabular text-sm font-bold"
            >
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {formatHour24(h)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowFares((s) => !s)}
              className={`retro-btn text-xs flex-1 justify-between ${showFares ? 'retro-btn-lilac' : ''}`}
            >
              <span>{showFares ? 'Hide Fare Rates' : 'Edit Local Fares (₹/km)'}</span>
              <span className="retro-btn-circle">
                <Sliders className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            </button>
            <button type="button" onClick={onOpenAssumptions} className="retro-btn text-xs">
              Assumptions
            </button>
          </div>
        </div>

        {/* Available Modes Selector */}
        <div className="pt-4 retro-dashed-rule">
          <span className="retro-display block text-xs font-extrabold uppercase tracking-wide text-[var(--retro-ink)] mb-2.5">
            Available Modes {noCostOnly ? '(Filtered to ₹0 modes only)' : ''}
          </span>
          <div className="flex flex-wrap gap-2.5">
            {ALL_TRANSPORT_MODES.filter((m) =>
              noCostOnly ? TRANSPORT_MODE_ASSUMPTIONS[m].isZeroCostDefault : true,
            ).map((mode) => {
              const meta = TRANSPORT_MODE_ASSUMPTIONS[mode];
              const active = activeModes.includes(mode);
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleMode(mode)}
                  className={`retro-btn text-xs ${active ? 'retro-btn-lilac' : ''}`}
                >
                  <span aria-hidden="true">{meta.symbol}</span>
                  <span>{meta.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Optional Editable Fare Rates */}
        {showFares && !noCostOnly && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 retro-dashed-rule">
            {ALL_TRANSPORT_MODES.filter(
              (m) => !TRANSPORT_MODE_ASSUMPTIONS[m].isZeroCostDefault,
            ).map((mode) => {
              const def = TRANSPORT_MODE_ASSUMPTIONS[mode];
              const cur = customFares[mode]?.farePerKmInr ?? def.defaultFareInrPerKm.mid;
              return (
                <label key={mode} className="text-xs space-y-1">
                  <span className="font-bold text-[var(--retro-ink-soft)] block">
                    {def.label} (₹/km)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={0.5}
                    value={cur}
                    onChange={(e) =>
                      setCustomFares((prev) => ({
                        ...prev,
                        [mode]: {
                          ...prev[mode],
                          farePerKmInr: Math.max(0, Number(e.target.value) || 0),
                        },
                      }))
                    }
                    className="w-full min-h-[44px] px-2.5 font-mono-tabular text-xs font-bold"
                  />
                </label>
              );
            })}
          </div>
        )}

        {/* Transparent Score Weight Sliders */}
        <div className="pt-4 retro-dashed-rule">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <span className="retro-display text-xs font-extrabold uppercase tracking-wide text-[var(--retro-ink)]">
              Transparent Ranking Weights
            </span>
            <span className="retro-highlight-bar text-[11px]">
              Exposure {evaluation.normalizedWeights.exposure}% · Emissions{' '}
              {evaluation.normalizedWeights.emissions}% · Time {evaluation.normalizedWeights.time}%
              · Cost {evaluation.normalizedWeights.cost}%
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {(
              [
                ['exposure', 'Health Exposure'],
                ['emissions', 'CO₂ & Emissions'],
                ['time', 'Door-to-Door Time'],
                ['cost', 'Trip Cost (₹)'],
              ] as Array<[keyof ScenarioWeights, string]>
            ).map(([key, label]) => (
              <label key={key} className="text-xs space-y-1.5">
                <span className="flex justify-between text-[var(--retro-ink)] font-bold">
                  <span>{label}</span>
                  <span className="font-mono-tabular">{weights[key]}</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={weights[key]}
                  onChange={(e) =>
                    setWeights((prev) => ({ ...prev, [key]: Number(e.target.value) }))
                  }
                  className="airally-slider"
                />
              </label>
            ))}
          </div>
        </div>
      </section>

      {/* PLAIN-LANGUAGE TRADE-OFF SUMMARY (Folded Acid-Lemon Sticky Note) */}
      <section className="retro-sticky-note p-5 space-y-2.5">
        <div className="flex items-center gap-2 retro-display text-xs font-extrabold uppercase tracking-wider">
          <Sparkles className="w-4 h-4" aria-hidden="true" />
          <span>Deterministic Trade-Off Summary</span>
        </div>
        <p className="text-sm font-medium leading-relaxed">{evaluation.tradeoffExplanation}</p>
        <p className="text-xs flex items-start gap-1.5 pt-2 border-t border-dashed border-[#111111]/40">
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{evaluation.limitationNote}</span>
        </p>
      </section>

      {/* ACCESSIBLE COMPARISON TABLE (NOT COLOUR-ONLY) */}
      <section className="retro-card p-5 overflow-x-auto">
        <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b-[1.5px] border-[var(--retro-border)]">
          <h2 className="text-lg font-extrabold text-[var(--retro-ink)]">
            Ranked Mode × Departure-Time Options
          </h2>
          <span className="text-[11px] font-mono-tabular text-[var(--retro-muted)]">
            LOW–HIGH RANGES
          </span>
        </div>
        <table className="w-full text-left border-collapse text-xs sm:text-sm min-w-[680px]">
          <thead>
            <tr className="border-b-[1.5px] border-[var(--retro-border)] text-[var(--retro-ink)] text-[11px] uppercase">
              <th scope="col" className="py-2.5 pr-3">
                Rank
              </th>
              <th scope="col" className="py-2.5 pr-3">
                Mode &amp; Departure
              </th>
              <th scope="col" className="py-2.5 pr-3">
                Exposure (µg/m³-h)
              </th>
              <th scope="col" className="py-2.5 pr-3">
                Emissions (CO₂ / PM2.5)
              </th>
              <th scope="col" className="py-2.5 pr-3">
                Door-to-Door
              </th>
              <th scope="col" className="py-2.5 pr-3">
                Est. Cost
              </th>
              <th scope="col" className="py-2.5">
                Score
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-dashed divide-[var(--retro-rule)]">
            {evaluation.options.slice(0, 12).map((opt) => (
              <tr
                key={opt.id}
                className={
                  opt.rank === 1 ? 'bg-[#f3fa8e]/45 dark:bg-[#b287f5]/15 font-semibold' : ''
                }
              >
                <td className="py-3 pr-3 font-mono-tabular">
                  {opt.rank === 1 ? (
                    <span className="retro-highlight-bar text-xs">#01 ★</span>
                  ) : (
                    <span className="retro-step-num text-sm">
                      #{String(opt.rank).padStart(2, '0')}
                    </span>
                  )}
                </td>
                <td className="py-3 pr-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span aria-hidden="true">{opt.modeSymbol}</span>
                    <span className="retro-display font-extrabold text-[var(--retro-ink)]">
                      {opt.modeLabel}
                    </span>
                    <span className="font-mono-tabular text-xs font-bold text-[var(--retro-muted)]">
                      @ {opt.departureLabel}
                    </span>
                    {opt.hasIllustrativeFactors && (
                      <span className="px-1.5 py-0.5 rounded border border-[var(--retro-border)] bg-[var(--retro-card-alt)] text-[10px] font-bold">
                        Illustrative
                      </span>
                    )}
                  </div>
                </td>
                <td className="py-3 pr-3 font-mono-tabular font-semibold">
                  {opt.exposureUgm3h.low}–{opt.exposureUgm3h.high}
                </td>
                <td className="py-3 pr-3 font-mono-tabular">
                  <div className="font-semibold">
                    {opt.co2Grams.low}–{opt.co2Grams.high} g CO₂
                  </div>
                  <div className="text-[11px] text-[var(--retro-muted)]">
                    {opt.pm25Grams.low}–{opt.pm25Grams.high} g PM2.5
                  </div>
                </td>
                <td className="py-3 pr-3 font-mono-tabular">
                  {opt.doorToDoorMinutes.low}–{opt.doorToDoorMinutes.high} min
                </td>
                <td className="py-3 pr-3 font-mono-tabular font-semibold">
                  {opt.isZeroCost ? '₹0 Free' : `₹${opt.costInr.low}–${opt.costInr.high}`}
                </td>
                <td className="py-3 font-mono-tabular font-extrabold text-[var(--retro-ink)]">
                  {opt.score}/100
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* INTERACTIVE "WHAT IF?" SIMULATOR PANEL (BEFORE/AFTER DELTA) */}
      <section className="retro-card p-5 space-y-5">
        <div className="pb-3 border-b-[1.5px] border-[var(--retro-border)]">
          <h2 className="text-lg font-extrabold text-[var(--retro-ink)]">
            &ldquo;What if?&rdquo; Trip Simulator
          </h2>
          <p className="text-xs text-[var(--retro-muted)] mt-0.5">
            Change mode, departure time, or trip distance to see instant before/after exposure and
            emission deltas via the same engine.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="text-xs space-y-1.5">
            <span className="retro-display font-extrabold uppercase text-[var(--retro-ink)] block">
              What-If Mode
            </span>
            <select
              value={effectiveWhatIfMode}
              onChange={(e) => setWhatIfMode(e.target.value as TransportMode)}
              className="w-full min-h-[44px] px-3 text-sm font-bold"
            >
              {ALL_TRANSPORT_MODES.filter((m) =>
                noCostOnly ? TRANSPORT_MODE_ASSUMPTIONS[m].isZeroCostDefault : true,
              ).map((mode) => (
                <option key={mode} value={mode}>
                  {TRANSPORT_MODE_ASSUMPTIONS[mode].label}
                </option>
              ))}
            </select>
          </label>

          <label className="text-xs space-y-1.5">
            <span className="retro-display font-extrabold uppercase text-[var(--retro-ink)] block">
              What-If Departure
            </span>
            <select
              value={whatIfHour}
              onChange={(e) => setWhatIfHour(Number(e.target.value))}
              className="w-full min-h-[44px] px-3 font-mono-tabular text-sm font-bold"
            >
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {formatHour24(h)}
                </option>
              ))}
            </select>
          </label>

          <label className="text-xs space-y-1.5">
            <span className="retro-display font-extrabold uppercase text-[var(--retro-ink)] block">
              What-If Distance (km)
            </span>
            <input
              type="number"
              min={0}
              max={100}
              step={0.5}
              value={whatIfDistanceKm}
              onChange={(e) => setWhatIfDistanceKm(Math.max(0, Number(e.target.value) || 0))}
              className="w-full min-h-[44px] px-3 font-mono-tabular text-sm font-bold"
            />
          </label>
        </div>

        {/* Before / After Delta Cards: Paper -> Obsidian Delta -> Electric Lilac */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
          <div className="kpi-tile p-4 text-xs space-y-1.5">
            <div className="retro-display font-extrabold text-[var(--retro-muted)] uppercase">
              01 · Usual Baseline
            </div>
            <div className="retro-display font-extrabold text-base text-[var(--retro-ink)]">
              {baselineTrip.modeLabel} @ {baselineTrip.departureLabel}
            </div>
            <div className="font-mono-tabular pt-1 retro-dashed-rule">
              Exposure: {baselineTrip.exposureUgm3h.low}–{baselineTrip.exposureUgm3h.high} µg/m³-h
            </div>
            <div className="font-mono-tabular">
              CO₂: {baselineTrip.co2Grams.low}–{baselineTrip.co2Grams.high} g
            </div>
          </div>

          <div className="retro-card-obsidian p-4 text-xs space-y-2">
            <div className="font-bold text-[#f3fa8e] flex items-center gap-1 uppercase tracking-wider">
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              Before → After Delta
            </div>
            <div className="font-mono-tabular font-extrabold text-xl text-white">
              {whatIfDelta.exposureDeltaMidUgm3h > 0 ? '+' : ''}
              {whatIfDelta.exposureDeltaMidUgm3h} µg/m³-h{' '}
              <span className="text-sm text-[#f3fa8e]">({whatIfDelta.exposureDeltaPct}%)</span>
            </div>
            <div className="font-mono-tabular text-slate-300 pt-1.5 border-t border-dashed border-white/25">
              CO₂: {whatIfDelta.co2DeltaMidGrams > 0 ? '+' : ''}
              {whatIfDelta.co2DeltaMidGrams} g · Time:{' '}
              {whatIfDelta.timeDeltaMidMinutes > 0 ? '+' : ''}
              {whatIfDelta.timeDeltaMidMinutes}m · Cost:{' '}
              {whatIfDelta.costDeltaMidInr > 0 ? '+' : ''}₹{whatIfDelta.costDeltaMidInr}
            </div>
          </div>

          <div className="retro-card-lilac p-4 text-xs space-y-1.5">
            <div className="retro-display font-extrabold text-[#111111] uppercase">
              02 · What-If Choice
            </div>
            <div className="retro-display font-extrabold text-base text-[#111111]">
              {whatIfTrip.modeLabel} @ {whatIfTrip.departureLabel}
            </div>
            <div className="font-mono-tabular pt-1 border-t border-dashed border-[#111111]/35 font-semibold">
              Exposure: {whatIfTrip.exposureUgm3h.low}–{whatIfTrip.exposureUgm3h.high} µg/m³-h
            </div>
            <div className="font-mono-tabular font-semibold">
              CO₂: {whatIfTrip.co2Grams.low}–{whatIfTrip.co2Grams.high} g
            </div>
          </div>
        </div>

        <p className="text-xs text-[var(--retro-ink-soft)] pt-2 retro-dashed-rule">
          {whatIfDelta.summary}
        </p>
      </section>
    </div>
  );
};
