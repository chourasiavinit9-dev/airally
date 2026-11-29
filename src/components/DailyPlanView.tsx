import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock,
  Download,
  GraduationCap,
  Info,
  MapPin,
  Mic,
  MicOff,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Volume2,
  VolumeX,
  Wind,
  Zap,
} from 'lucide-react';
import {
  ACTIVITY_FACTORS,
  COOKING_VENTILATION_RETENTION,
  INFILTRATION_FACTORS,
  INDOOR_SOURCE_UGM3,
  MASK_PENETRATION,
  PURIFIER_RETENTION_FACTOR,
  SEALING_REDUCTION_MULTIPLIER,
} from '../lib/assumptions.ts';
import {
  buildBaselineSchedule,
  buildPlannedSchedule,
  calculateExposureReceipt,
  computeCigaretteEquivalentAid,
  selectDefaultInterventions,
  type PlanInterventionFlags,
} from '../lib/impactEngine.ts';
import type {
  AirQualitySnapshot,
  CostTier,
  DailyPlanResponse,
  HouseholdProfile,
} from '../../lib/types.ts';
import { getSpeechLangCode, type I18nDict } from '../i18n/index.ts';
import { buildFiveMinuteQuickList, filterZeroCostActions } from '../lib/noCostMode.ts';
import { detectVoiceAvailability } from '../lib/voiceGuide.ts';
import {
  AQI_LEVEL_VISUALS,
  formatHourFull,
  formatHourShort,
  resolveAqiDisplay,
  type AqiStandard,
} from '../utils/aqiUi.ts';
import { MiniLeafletMap } from './MiniLeafletMap.tsx';
import { ArcRiskGauge, ConfidenceLineChart, type ConfidencePoint } from './PrecisionCharts.tsx';

interface DailyPlanViewProps {
  profile: HouseholdProfile;
  airQuality: AirQualitySnapshot | null;
  plan: DailyPlanResponse | null;
  loading: boolean;
  error: string | null;
  completedIds: string[];
  onToggleAction: (actionId: string) => void;
  onRefresh: (voiceNote?: string) => void;
  onOpenAssumptions: () => void;
  onOpenSchoolMode?: () => void;
  noCostOnly?: boolean;
  dataSaver?: boolean;
  isOnline?: boolean;
  aqiStandard?: AqiStandard;
  dict: I18nDict;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function isTierAffordable(tier: CostTier, budget: HouseholdProfile['budgetTier']): boolean {
  if (tier === 'free') return true;
  if (tier === 'low') return budget === '500' || budget === '5000';
  return budget === '5000';
}

export function DailyPlanView({
  profile,
  airQuality,
  plan,
  loading,
  error,
  completedIds,
  onToggleAction,
  onRefresh,
  onOpenAssumptions,
  onOpenSchoolMode,
  noCostOnly = false,
  dataSaver = false,
  isOnline = true,
  aqiStandard = 'india',
  dict,
}: DailyPlanViewProps) {
  const [speaking, setSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceFeedback, setVoiceFeedback] = useState<string | null>(null);
  const [simFlags, setSimFlags] = useState<PlanInterventionFlags>(() =>
    selectDefaultInterventions(profile),
  );

  useEffect(() => {
    setSimFlags(selectDefaultInterventions(profile));
  }, [profile]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const simulatedReceipt = useMemo(() => {
    if (!airQuality) return plan?.receipt ?? null;
    return calculateExposureReceipt(profile, airQuality.hourly, undefined, simFlags);
  }, [profile, airQuality, simFlags, plan?.receipt]);

  const cigaretteAid = useMemo(() => {
    if (!simulatedReceipt) return null;
    return computeCigaretteEquivalentAid(simulatedReceipt.avoidedDoseUgm3h);
  }, [simulatedReceipt]);

  const hourlyConfidencePoints = useMemo<ConfidencePoint[]>(() => {
    if (!airQuality || airQuality.hourly.length === 0) return [];
    const baseSched = buildBaselineSchedule(profile);
    const planSched = buildPlannedSchedule(baseSched, airQuality.hourly, profile, simFlags);
    const infKey = `${profile.homeType}_${profile.windows}` as keyof typeof INFILTRATION_FACTORS;
    const infMid = (INFILTRATION_FACTORS[infKey] ?? INFILTRATION_FACTORS.apartment_leaky).mid;
    const cookBase = INDOOR_SOURCE_UGM3[profile.cookingFuel] ?? INDOOR_SOURCE_UGM3.lpg;
    const maskPen = simFlags.wearN95Outdoors ? MASK_PENETRATION.n95_ffp2 : MASK_PENETRATION.none;
    const purMode = profile.hasPurifier
      ? PURIFIER_RETENTION_FACTOR.hepa
      : PURIFIER_RETENTION_FACTOR.diy_cr_box;

    return airQuality.hourly.slice(0, 24).map((h) => {
      const bSlot = baseSched.find((s) => s.hour === h.hour) ?? baseSched[0];
      const pSlot = planSched.find((s) => s.hour === h.hour) ?? bSlot;

      const bOut = bSlot.minutesOutdoors / 60;
      const bIn = 1 - bOut;
      const bAct = ACTIVITY_FACTORS[bSlot.activity] ?? 1;
      const bSrc =
        (bSlot.isCookingHour ? cookBase : 0) +
        (bSlot.isIncenseHour ? INDOOR_SOURCE_UGM3.incense_or_coil_per_hour : 0);
      const baseline = h.pm25 * bOut * bAct + (h.pm25 * infMid + bSrc) * bIn;

      const pOut = pSlot.minutesOutdoors / 60;
      const pIn = 1 - pOut;
      const pAct = ACTIVITY_FACTORS[pSlot.activity] ?? 1;

      const calcPlan = (sealM: number, cookM: number, purM: number, maskM: number) => {
        const src =
          (pSlot.isCookingHour ? cookBase * cookM : 0) +
          (pSlot.isIncenseHour ? INDOOR_SOURCE_UGM3.incense_or_coil_per_hour : 0);
        const indoor = (h.pm25 * infMid * sealM + src) * purM;
        return Math.min(baseline, h.pm25 * pOut * pAct * maskM + indoor * pIn);
      };

      const highRemaining = calcPlan(
        simFlags.sealAndCloseAtPeak ? SEALING_REDUCTION_MULTIPLIER.low : 1,
        simFlags.ventilateCookingAndSkipIncense ? COOKING_VENTILATION_RETENTION.low : 1,
        simFlags.useDiyOrHepaPurifier ? purMode.low : 1,
        maskPen.low,
      );
      const midRemaining = calcPlan(
        simFlags.sealAndCloseAtPeak ? SEALING_REDUCTION_MULTIPLIER.mid : 1,
        simFlags.ventilateCookingAndSkipIncense ? COOKING_VENTILATION_RETENTION.mid : 1,
        simFlags.useDiyOrHepaPurifier ? purMode.mid : 1,
        maskPen.mid,
      );
      const lowRemaining = calcPlan(
        simFlags.sealAndCloseAtPeak ? SEALING_REDUCTION_MULTIPLIER.high : 1,
        simFlags.ventilateCookingAndSkipIncense ? COOKING_VENTILATION_RETENTION.high : 1,
        simFlags.useDiyOrHepaPurifier ? purMode.high : 1,
        maskPen.high,
      );

      return {
        label: formatHourShort(h.hour),
        baseline: Math.round(baseline * 10) / 10,
        scenarioMid: Math.round(midRemaining * 10) / 10,
        scenarioLow: Math.round(lowRemaining * 10) / 10,
        scenarioHigh: Math.round(highRemaining * 10) / 10,
      };
    });
  }, [airQuality, profile, simFlags]);

  const handleToggleSpeech = () => {
    const speechAvailable = typeof window !== 'undefined' && 'speechSynthesis' in window;
    const voices = speechAvailable ? window.speechSynthesis.getVoices() : [];
    const availability = detectVoiceAvailability(profile.language, voices, speechAvailable);

    if (!availability.supported) {
      setVoiceFeedback(availability.fallbackMessage);
      return;
    }
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    if (!plan) return;

    window.speechSynthesis.cancel();
    const visiblePlanActions = noCostOnly ? filterZeroCostActions(plan.actions) : plan.actions;
    const spokenText = [
      plan.status.one_line,
      visiblePlanActions.map((a, idx) => `${idx + 1}. ${a.time}. ${a.title}. ${a.why}`).join(' '),
      plan.receipt_summary,
      plan.tomorrow_tip,
    ].join(' ');

    const utterance = new SpeechSynthesisUtterance(spokenText);
    utterance.lang = availability.langCode;
    const matchedVoice = voices.find((v) => v.name === availability.matchedVoiceName);
    if (matchedVoice) utterance.voice = matchedVoice;
    utterance.rate = 0.96;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setVoiceFeedback(
      dict.voice.readingPlan.replace(
        '{voice}',
        availability.matchedVoiceName ?? availability.langCode,
      ),
    );
    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  const handleVoiceAsk = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setVoiceFeedback(dict.voice.notSupportedBrowser);
      return;
    }

    const rec = new SpeechRec();
    rec.lang = getSpeechLangCode(profile.language);
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    setListening(true);
    setVoiceFeedback(dict.voice.listeningHint);

    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim();
      setListening(false);
      if (transcript) {
        setVoiceFeedback(dict.voice.heard.replace('{transcript}', transcript));
        onRefresh(transcript);
      }
    };
    rec.onerror = () => {
      setListening(false);
      setVoiceFeedback(dict.voice.error);
    };
    rec.onend = () => setListening(false);
    rec.start();
  };

  const handleExportPlanCsv = () => {
    if (!plan) return;
    const rows = [
      ['Time', 'Action', 'Cost Tier', 'Impact Range', 'Confidence', 'Why'],
      ...plan.actions.map((a) => [
        a.time,
        a.title,
        a.cost_tier,
        a.impact_range,
        a.confidence,
        a.why,
      ]),
    ];
    const csv = rows
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `airally-daily-plan-${profile.pincode || 'local'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading && !plan) {
    return (
      <div className="space-y-5">
        <div className="h-44 rounded-2xl frosted-panel animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
          <div className="md:col-span-7 h-72 rounded-2xl frosted-panel animate-pulse" />
          <div className="md:col-span-5 h-72 rounded-2xl frosted-panel animate-pulse" />
        </div>
      </div>
    );
  }

  if (error && !plan) {
    return (
      <div className="p-6 rounded-2xl frosted-panel border-red-600/50 space-y-3">
        <div className="flex items-center gap-2 text-red-700 dark:text-red-400 font-bold">
          <AlertTriangle className="w-5 h-5" /> {dict.plan.unableToLoad}
        </div>
        <p className="text-sm text-[var(--text-secondary)]">{error}</p>
        <button
          type="button"
          onClick={() => onRefresh()}
          className="min-h-[44px] px-4 rounded-xl bg-sky-700 text-white font-semibold text-sm cursor-pointer"
        >
          {dict.plan.retry}
        </button>
      </div>
    );
  }

  if (!plan || !airQuality || !simulatedReceipt || !cigaretteAid) return null;

  const aqiDisplay = resolveAqiDisplay(airQuality.pm25, airQuality.aqi, aqiStandard);
  const levelVis = AQI_LEVEL_VISUALS[aqiDisplay.level];
  const gaugeTone =
    aqiDisplay.level === 'good'
      ? 'safe'
      : aqiDisplay.level === 'moderate' || aqiDisplay.level === 'sensitive'
        ? 'moderate'
        : aqiDisplay.level === 'unhealthy'
          ? 'high'
          : 'severe';

  const completedCount = plan.actions.filter((a) => completedIds.includes(a.id)).length;
  const progressRatio = plan.actions.length > 0 ? completedCount / plan.actions.length : 0;

  const maxBar = Math.max(
    1,
    simulatedReceipt.baselineAvg24hPm25,
    simulatedReceipt.plannedAvg24hPm25.high,
  );
  const basePctWidth = Math.min(
    100,
    Math.round((simulatedReceipt.baselineAvg24hPm25 / maxBar) * 100),
  );
  const planLowWidth = Math.min(
    100,
    Math.round((simulatedReceipt.plannedAvg24hPm25.low / maxBar) * 100),
  );
  const planMidWidth = Math.min(
    100,
    Math.round((simulatedReceipt.plannedAvg24hPm25.mid / maxBar) * 100),
  );
  const planHighWidth = Math.min(
    100,
    Math.round((simulatedReceipt.plannedAvg24hPm25.high / maxBar) * 100),
  );

  const affordableActions = noCostOnly
    ? filterZeroCostActions(plan.actions)
    : plan.actions.filter((a) => isTierAffordable(a.cost_tier, profile.budgetTier));
  const laterActions = noCostOnly
    ? []
    : plan.actions.filter((a) => !isTierAffordable(a.cost_tier, profile.budgetTier));
  const fiveMinuteTopList = noCostOnly ? buildFiveMinuteQuickList(plan.actions) : [];

  const leverConfigs: Array<{
    key: keyof PlanInterventionFlags;
    label: string;
    cost: string;
    tier: CostTier;
    hint: string;
  }> = [
    {
      key: 'sealAndCloseAtPeak',
      label: 'Close windows & seal door gaps at peak',
      cost: dict.badges.free,
      tier: 'free',
      hint: 'Cuts outdoor infiltration 12–32% (illustrative)',
    },
    {
      key: 'shiftOutdoorToCleanerWindow',
      label: 'Shift errands & play to cleanest afternoon slot',
      cost: dict.badges.free,
      tier: 'free',
      hint: `Best window: ${formatHourFull(airQuality.bestWindow.startHour)}–${formatHourFull(airQuality.bestWindow.endHour)}`,
    },
    {
      key: 'ventilateCookingAndSkipIncense',
      label: 'Ventilate kitchen & skip incense / mosquito coils',
      cost: dict.badges.free,
      tier: 'free',
      hint: 'Avoids indoor combustion spikes',
    },
    {
      key: 'wearN95Outdoors',
      label: 'Wear well-fitted N95/FFP2 respirator outdoors',
      cost: dict.badges.low,
      tier: 'low',
      hint: '65–88% real-world PM2.5 cut (illustrative)',
    },
    {
      key: 'useDiyOrHepaPurifier',
      label: profile.hasPurifier
        ? 'Run bedroom HEPA purifier'
        : 'Run DIY Corsi-Rosenthal box-fan filter',
      cost: profile.hasPurifier ? dict.badges.free : dict.badges.medium,
      tier: profile.hasPurifier ? 'free' : 'medium',
      hint: '42–72% drop in closed sleeping room (illustrative)',
    },
  ];

  const affordableLevers = noCostOnly
    ? leverConfigs.filter((l) => l.tier === 'free')
    : leverConfigs.filter((l) => isTierAffordable(l.tier, profile.budgetTier));
  const laterLevers = noCostOnly
    ? []
    : leverConfigs.filter((l) => !isTierAffordable(l.tier, profile.budgetTier));

  const isDemo = Boolean(airQuality.demoMode || plan.meta.demoMode);
  const locationTime = new Date(airQuality.timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className="retro-editorial-scope space-y-6">
      {/* HERO CARD FIRST (Mobile-first single column below 768px) */}
      <section className="retro-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 mb-5 border-b-[1.5px] border-[var(--retro-border)] text-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="retro-highlight-bar">
              {isDemo ? (
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Radio className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {isDemo ? dict.badges.demo : dict.badges.live} · {locationTime}
            </span>
            <span className="font-bold text-[var(--retro-ink)] inline-flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5" />
              {profile.city}
            </span>
            <span className="text-[var(--retro-muted)]">
              ({airQuality.source === 'measured' ? dict.badges.measured : dict.badges.modelled})
            </span>
            <span
              data-testid="plan-explainer-badge"
              className={`px-2 py-0.5 rounded-md border font-mono-tabular font-bold text-[11px] ${
                plan.meta.provider !== 'rule-based'
                  ? 'bg-sky-500/12 border-sky-700/40 text-sky-900 dark:text-sky-300'
                  : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--retro-muted)]'
              }`}
            >
              {plan.meta.provider !== 'rule-based' ? dict.ai.explainedByAi : dict.ai.ruleBased}
            </span>
          </div>
          <span className="retro-mono text-[11px] font-bold uppercase tracking-wider text-[var(--retro-muted)]">
            {completedCount}/{plan.actions.length} DONE · {Math.round(progressRatio * 100)}%
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch">
          {/* Left Hero Copy + Stark Obsidian Exposure Avoided Stat Card */}
          <div className="md:col-span-7 flex flex-col justify-between space-y-4">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--retro-ink)] leading-tight">
              {aqiStandard === 'india' &&
              /\bAQI\s+\d+/i.test(plan.status.one_line) &&
              !/India AQI/i.test(plan.status.one_line)
                ? `India AQI ${aqiDisplay.value} (${aqiDisplay.categoryLabel}) at ${airQuality.pm25} µg/m³ PM2.5 — cleanest window is ${formatHourFull(airQuality.bestWindow.startHour)} – ${formatHourFull(airQuality.bestWindow.endHour)}.`
                : plan.status.one_line}
            </h1>

            {/* HEADLINE METRIC: Stark Obsidian KPI Card (Screenshot 1 "70%" aesthetic) */}
            <div className="retro-card-obsidian p-5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[var(--retro-obsidian-muted)] uppercase tracking-wide">
                  {dict.plan.exposureAvoidedHeadline}
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-[#f3fa8e] text-[#111111] font-mono-tabular font-bold text-xs">
                  −{simulatedReceipt.percentReduction.low}% to −
                  {simulatedReceipt.percentReduction.high}%
                </span>
              </div>
              <div className="text-3xl sm:text-4xl font-extrabold font-mono-tabular text-white tracking-tight">
                {simulatedReceipt.avoidedDoseUgm3h.low} – {simulatedReceipt.avoidedDoseUgm3h.high}{' '}
                <span className="text-sm font-semibold text-slate-300">µg/m³-hours</span>
              </div>
              {/* SECONDARY CIGARETTE EQUIVALENT — Clearly labelled Rough Communication Aid with Formula Modal Trigger */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-dashed border-white/25 text-xs text-slate-200">
                <span>
                  <strong className="font-bold text-white">{dict.plan.cigaretteAidLabel}:</strong> ~
                  {cigaretteAid.cigarettesAvoided.low}–{cigaretteAid.cigarettesAvoided.high}{' '}
                  cigarettes/day{' '}
                  <span className="text-slate-400">({dict.badges.illustrative})</span>
                </span>
                <button
                  type="button"
                  onClick={onOpenAssumptions}
                  className="min-h-[36px] px-2.5 rounded-full bg-white/10 hover:bg-white/20 text-[#f3fa8e] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Info className="w-3.5 h-3.5" />
                  {dict.plan.seeFormula}
                </button>
              </div>
            </div>
          </div>

          {/* Right Hero: Semicircular Air Risk Gauge inside Crisp Print Card */}
          <div className="md:col-span-5 retro-card p-4 flex flex-col justify-between bg-[var(--retro-card-alt)]">
            <div className="flex items-center justify-between text-xs pb-2 mb-1 border-b-[1.5px] border-[var(--retro-border)]">
              <span className="retro-display font-bold text-sm text-[var(--retro-ink)]">
                Air Risk Assessment
              </span>
              <span className="retro-highlight-bar text-[10px]">{aqiDisplay.label}</span>
            </div>
            <ArcRiskGauge
              value={aqiDisplay.value}
              max={500}
              displayValue={String(aqiDisplay.value)}
              statusLabel={aqiDisplay.categoryLabel}
              statusTone={gaugeTone}
              caption={airQuality.sourceLabel}
              ticks={[0, 100, 200, 300, 400, 500]}
            />
          </div>
        </div>
      </section>

      {/* QUICK ACTIONS & EXPORT STRIP (Tactile Pill/Rounded Retro Buttons with Circular Icon Badges) */}
      <section className="retro-card p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
          <button
            type="button"
            data-testid="plan-listen-btn"
            onClick={handleToggleSpeech}
            className={`retro-btn justify-between text-xs sm:text-sm whitespace-nowrap ${
              speaking ? 'retro-btn-obsidian' : 'retro-btn-lilac'
            }`}
          >
            <span>{speaking ? dict.plan.stopAudio : dict.plan.listenPlan}</span>
            <span className="retro-btn-circle">
              {speaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </span>
          </button>

          <button
            type="button"
            onClick={handleVoiceAsk}
            disabled={!isOnline}
            title={!isOnline ? 'Voice question refresh requires a network connection' : undefined}
            className={`retro-btn justify-between text-xs sm:text-sm whitespace-nowrap ${
              !isOnline ? 'opacity-50 cursor-not-allowed' : listening ? 'retro-btn-obsidian' : ''
            }`}
          >
            <span>{listening ? dict.voice.listening : dict.plan.voiceAsk}</span>
            <span className="retro-btn-circle">
              {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            </span>
          </button>

          {onOpenSchoolMode && (
            <button
              type="button"
              onClick={onOpenSchoolMode}
              className="retro-btn justify-between text-xs sm:text-sm whitespace-nowrap"
            >
              <span>{dict.school.openBtn}</span>
              <span className="retro-btn-circle">
                <GraduationCap className="w-3.5 h-3.5" />
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExportPlanCsv}
            className="retro-btn justify-between text-xs sm:text-sm whitespace-nowrap"
          >
            <span>{dict.plan.exportCsv}</span>
            <span className="retro-btn-circle">
              <Download className="w-3.5 h-3.5" />
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenAssumptions}
            className="retro-btn justify-between text-xs sm:text-sm whitespace-nowrap"
          >
            <span>{dict.plan.viewAssumptions}</span>
            <span className="retro-btn-circle">
              <BookOpen className="w-3.5 h-3.5" />
            </span>
          </button>
        </div>

        {voiceFeedback && (
          <p
            data-testid="voice-feedback-note"
            role="status"
            className="mt-3 text-xs text-[var(--retro-ink)] bg-[var(--retro-card-alt)] border border-dashed border-[var(--retro-border)] rounded-lg px-3 py-2"
          >
            {voiceFeedback}
          </p>
        )}
      </section>

      {/* LOCATION SNAPSHOT + SMALL LEAFLET MAP (OSM tiles + home pin + PM2.5 stations) */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch">
        <section className="md:col-span-7 retro-card p-5 flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between gap-3 pb-3 border-b-[1.5px] border-[var(--retro-border)]">
            <h2 className="text-lg font-extrabold text-[var(--retro-ink)]">
              {dict.plan.exposureSnapshot}
            </h2>
            <button
              type="button"
              onClick={() => onRefresh()}
              disabled={loading}
              className="retro-btn text-xs py-0 px-3"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              {dict.plan.refresh}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="retro-card-obsidian p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                  Current PM2.5
                </span>
                <span className="w-7 h-7 rounded-full border border-white/40 flex items-center justify-center text-white">
                  <Wind className="w-3.5 h-3.5" />
                </span>
              </div>
              <div className="text-3xl font-extrabold font-mono-tabular text-white">
                {airQuality.pm25} <span className="text-xs font-medium text-slate-300">µg/m³</span>
              </div>
              <div className="text-[11px] text-slate-300">
                Wind {airQuality.currentWeather.windKmh} km/h ·{' '}
                {airQuality.currentWeather.inversionRisk} inversion
              </div>
            </div>

            <div className="retro-card-lilac p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#111111]">
                  Cleanest Window
                </span>
                <span className="w-7 h-7 rounded-full border-[1.5px] border-[#111111] bg-white flex items-center justify-center text-[#111111]">
                  <Clock className="w-3.5 h-3.5" />
                </span>
              </div>
              <div className="text-2xl font-extrabold font-mono-tabular text-[#111111]">
                {formatHourShort(airQuality.bestWindow.startHour)}–
                {formatHourShort(airQuality.bestWindow.endHour)}
              </div>
              <div className="text-[11px] text-[#111111] font-bold">
                ↓ Avg {airQuality.bestWindow.avgPm25} µg/m³ (peak {airQuality.worstWindow.avgPm25})
              </div>
            </div>

            <div className="kpi-tile p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--retro-muted)]">
                  Planned 24h Avg
                </span>
                <ShieldCheck className="w-4 h-4 text-[var(--retro-ink)]" />
              </div>
              <div className="text-2xl font-extrabold font-mono-tabular text-[var(--retro-ink)]">
                {simulatedReceipt.plannedAvg24hPm25.low}–{simulatedReceipt.plannedAvg24hPm25.high}{' '}
                <span className="text-xs font-medium text-[var(--retro-muted)]">µg/m³</span>
              </div>
              <div className="text-[11px] text-[var(--retro-ink-soft)]">
                Down from {simulatedReceipt.baselineAvg24hPm25} µg/m³ baseline
              </div>
            </div>

            <div className="kpi-tile p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--retro-muted)]">
                  WHO 24h Ratio (15 <span className="normal-case">µg/m³</span>)
                </span>
                <Activity className="w-4 h-4 text-[var(--retro-ink)]" />
              </div>
              <div className="text-2xl font-extrabold font-mono-tabular text-[var(--retro-ink)]">
                {simulatedReceipt.whoMultipleBaseline}× → {simulatedReceipt.whoMultiplePlanned.mid}×
              </div>
              <div className={`text-[11px] font-bold ${levelVis.textClass}`}>
                {completedCount}/{plan.actions.length} plan steps checked
              </div>
            </div>
          </div>
        </section>

        {/* Small Leaflet Map Card (OSM tiles + home pin + nearest stations) */}
        <section className="md:col-span-5 retro-card p-5 flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between gap-2 pb-3 border-b-[1.5px] border-[var(--retro-border)]">
            <div>
              <h2 className="text-lg font-extrabold text-[var(--retro-ink)]">
                Nearby Stations Map
              </h2>
              <p className="text-[11px] text-[var(--retro-muted)]">
                Home pin &amp; stations within 25 km (OSM tiles)
              </p>
            </div>
            <span className="retro-highlight-bar text-[11px]">
              {isDemo ? dict.badges.demo : dict.badges.live}
            </span>
          </div>

          {dataSaver ? (
            <div
              data-testid="data-saver-map-placeholder"
              className="retro-sticky-note p-4 text-xs space-y-1.5"
            >
              <div className="retro-display font-extrabold text-sm">
                Data-Saver Mode Active — Map Tiles Skipped
              </div>
              <p>
                Home: {profile.city} · Current PM2.5: {airQuality.pm25} µg/m³ (
                {airQuality.nearbyStations.length} nearby station(s)).
              </p>
            </div>
          ) : (
            <div className="rounded-xl overflow-hidden border-[1.5px] border-[var(--retro-border)]">
              <MiniLeafletMap profile={profile} airQuality={airQuality} heightClass="h-56" />
            </div>
          )}

          <div className="text-[11px] text-[var(--retro-muted)] flex items-center justify-between pt-1 retro-dashed-rule">
            <span>{airQuality.nearbyStations.length} station(s) shown</span>
            <span className="font-mono-tabular font-bold">{locationTime}</span>
          </div>
        </section>
      </div>

      {/* INTERACTIVE 24-HOUR EXPOSURE SCENARIO SIMULATOR */}
      <section className="grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch">
        <div className="md:col-span-4 retro-card p-5 space-y-4">
          <div className="pb-3 border-b-[1.5px] border-[var(--retro-border)]">
            <h2 className="text-lg font-extrabold text-[var(--retro-ink)] flex items-center gap-2">
              <Sliders className="w-4 h-4" />
              Adjust Protection Levers
            </h2>
            <p className="text-[11px] text-[var(--retro-muted)] mt-1">
              Free options shown first. Toggle levers to recalculate ranges live in{' '}
              <code className="font-mono-tabular font-bold">impactEngine.ts</code>.
            </p>
          </div>

          <div className="divide-y divide-dashed divide-[var(--retro-rule)]">
            {affordableLevers.map((lever) => (
              <label
                key={lever.key}
                className="min-h-[44px] py-3 first:pt-1 flex items-start justify-between gap-3 cursor-pointer"
              >
                <div className="space-y-0.5">
                  <div className="retro-display text-xs sm:text-sm font-bold text-[var(--retro-ink)] leading-snug">
                    {lever.label}
                  </div>
                  <div className="text-[11px] text-[var(--retro-muted)]">
                    {lever.cost} · {lever.hint}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={simFlags[lever.key]}
                  onChange={(e) =>
                    setSimFlags((prev) => ({ ...prev, [lever.key]: e.target.checked }))
                  }
                  className="mt-1 w-5 h-5 accent-[#111111] dark:accent-[#b287f5] rounded shrink-0 cursor-pointer"
                />
              </label>
            ))}
          </div>

          {/* Unaffordable Levers Collapsed Under "Later, when you can" */}
          {laterLevers.length > 0 && (
            <details className="rounded-xl border-[1.5px] border-[var(--retro-border)] bg-[var(--retro-card-alt)] p-3">
              <summary className="min-h-[44px] flex items-center justify-between text-xs font-bold text-[var(--retro-ink)] cursor-pointer list-none">
                <span>
                  {dict.badges.laterWhenYouCan} ({laterLevers.length})
                </span>
                <ChevronDown className="w-4 h-4" />
              </summary>
              <p className="text-[11px] text-[var(--retro-muted)] mb-2">{dict.plan.laterSubnote}</p>
              <div className="divide-y divide-dashed divide-[var(--retro-rule)]">
                {laterLevers.map((lever) => (
                  <label
                    key={lever.key}
                    className="min-h-[44px] py-2.5 flex items-start justify-between gap-3 cursor-pointer"
                  >
                    <div className="space-y-0.5">
                      <div className="text-xs font-bold text-[var(--retro-ink)]">{lever.label}</div>
                      <div className="text-[11px] text-[var(--retro-muted)]">
                        {lever.cost} · {lever.hint}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={simFlags[lever.key]}
                      onChange={(e) =>
                        setSimFlags((prev) => ({ ...prev, [lever.key]: e.target.checked }))
                      }
                      className="mt-1 w-5 h-5 accent-[#111111] dark:accent-[#b287f5] rounded shrink-0 cursor-pointer"
                    />
                  </label>
                ))}
              </div>
            </details>
          )}
        </div>

        <div className="md:col-span-8 retro-card p-5 flex flex-col justify-between space-y-5">
          <div className="pb-3 border-b-[1.5px] border-[var(--retro-border)]">
            <h2 className="text-lg font-extrabold text-[var(--retro-ink)]">
              24-Hour Exposure: Baseline vs. Your Plan
            </h2>
            <p className="text-[11px] text-[var(--retro-muted)] mt-0.5">
              Dashed square line = Usual day · Solid dot line = Plan (mid) · Hatched band = Low–High
              range
            </p>
          </div>

          {dataSaver ? (
            <div className="retro-sticky-note p-4 text-xs">
              Data-Saver Mode Active — large 24-hour chart hidden to save bandwidth. Baseline avg{' '}
              <strong className="font-mono-tabular">
                {simulatedReceipt.baselineAvg24hPm25} µg/m³
              </strong>{' '}
              → Planned{' '}
              <strong className="font-mono-tabular">
                {simulatedReceipt.plannedAvg24hPm25.low}–{simulatedReceipt.plannedAvg24hPm25.high}{' '}
                µg/m³
              </strong>
              .
            </div>
          ) : (
            <ConfidenceLineChart
              points={hourlyConfidencePoints}
              unit="µg/m³"
              baselineLabel="Usual Day"
              scenarioLabel={dict.plan.yourPlanMid}
              bandLabel="Low–High Range"
            />
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="kpi-tile p-3.5 space-y-1">
              <div className="text-[11px] font-bold uppercase text-[var(--retro-muted)]">
                Usual 24h Dose
              </div>
              <div className="text-lg font-extrabold font-mono-tabular text-[var(--retro-ink)]">
                {simulatedReceipt.baselineDailyDoseUgm3h} µg/m³·h
              </div>
              <div className="text-[11px] text-[var(--retro-muted)]">
                Avg {simulatedReceipt.baselineAvg24hPm25} µg/m³
              </div>
            </div>

            <div className="retro-card-obsidian p-3.5 space-y-1">
              <div className="text-[11px] font-bold uppercase text-slate-300">Avoided Exposure</div>
              <div className="text-lg font-extrabold font-mono-tabular text-[#f3fa8e]">
                {simulatedReceipt.avoidedDoseUgm3h.low}–{simulatedReceipt.avoidedDoseUgm3h.high}{' '}
                µg/m³·h
              </div>
              <div className="text-[11px] text-slate-300 font-semibold">
                Mid {simulatedReceipt.avoidedDoseUgm3h.mid} µg/m³·h
              </div>
            </div>

            <div className="retro-card-lilac p-3.5 space-y-1">
              <div className="text-[11px] font-bold uppercase text-[#111111]">24h Exposure Cut</div>
              <div className="text-lg font-extrabold font-mono-tabular text-[#111111]">
                −{simulatedReceipt.percentReduction.low}% to −
                {simulatedReceipt.percentReduction.high}%
              </div>
              <div className="text-[11px] text-[#111111] font-semibold">
                Mid estimate −{simulatedReceipt.percentReduction.mid}%
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* YOUR PLAN TODAY TIMELINE (Numbered 01 / 02 / 03 / 04 Print Card) + SERRATED IMPACT RECEIPT */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
        <section className="md:col-span-7 retro-card p-5 space-y-4">
          <div className="flex items-center justify-between gap-3 pb-3 border-b-[1.5px] border-[var(--retro-border)]">
            <div>
              <h2 className="text-lg font-extrabold text-[var(--retro-ink)]">
                {dict.plan.yourPlanToday}
              </h2>
              <p className="text-[11px] text-[var(--retro-muted)] mt-0.5">
                Free (₹0) steps first · Check actions off to update your Impact Receipt &amp; Clean
                Air Score
              </p>
            </div>
            <span className="retro-highlight-bar text-xs shrink-0">
              {completedCount}/{plan.actions.length} done
            </span>
          </div>

          {noCostOnly && fiveMinuteTopList.length > 0 && (
            <div data-testid="five-minute-top-list" className="retro-sticky-note p-4 space-y-2">
              <div className="flex items-center gap-1.5 retro-display text-sm font-extrabold">
                <Zap className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Do This in 5 Minutes (₹0 · Ordered by Impact per Effort)</span>
              </div>
              <ol className="space-y-1.5 text-xs list-decimal pl-5">
                {fiveMinuteTopList.map((item) => (
                  <li key={item.id}>
                    <span className="font-bold">{item.title}</span>{' '}
                    <span className="font-mono-tabular">(~{item.effortMinutes} min · ₹0)</span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {/* Numbered 01 / 02 / 03 / 04 vertical list echoing Screenshot 1 */}
          <ol className="divide-y-[1.5px] divide-[var(--retro-border)] border-[1.5px] border-[var(--retro-border)] rounded-2xl overflow-hidden bg-[var(--retro-card)]">
            {affordableActions.map((action, index) => {
              const done = completedIds.includes(action.id);
              const stepNum = String(index + 1).padStart(2, '0');
              const costLabel =
                action.cost_tier === 'free'
                  ? dict.badges.free
                  : action.cost_tier === 'low'
                    ? dict.badges.low
                    : dict.badges.medium;

              return (
                <li
                  key={action.id}
                  className={done ? 'bg-[var(--retro-card-alt)]' : 'bg-[var(--retro-card)]'}
                >
                  <button
                    type="button"
                    onClick={() => onToggleAction(action.id)}
                    className="w-full min-h-[44px] p-4 text-left flex items-start gap-4 group cursor-pointer hover:bg-[var(--retro-card-alt)] transition-colors"
                    aria-pressed={done}
                  >
                    <div className="flex flex-col items-center gap-1.5 shrink-0 pt-0.5">
                      <span className="retro-step-num text-2xl text-[var(--retro-ink)]">
                        {stepNum}
                      </span>
                      <span className="w-6 h-6 rounded-full border-[1.5px] border-[var(--retro-border)] flex items-center justify-center bg-[var(--retro-card)]">
                        {done ? (
                          <CheckCircle2 className="w-4 h-4 text-[var(--accent-emerald)]" />
                        ) : (
                          <Circle className="w-3.5 h-3.5 text-[var(--retro-muted)]" />
                        )}
                      </span>
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--retro-muted)]">
                        <span className="retro-highlight-bar text-[11px]">{action.time}</span>
                        <span className="font-bold text-[var(--retro-ink)]">{costLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{action.confidence} confidence</span>
                      </div>

                      <h3
                        className={`text-base font-extrabold mt-1.5 leading-snug ${
                          done
                            ? 'line-through text-[var(--retro-muted)]'
                            : 'text-[var(--retro-ink)]'
                        }`}
                      >
                        {action.title}
                      </h3>
                      <p className="text-xs text-[var(--retro-ink-soft)] mt-1 leading-relaxed">
                        {action.why}
                      </p>
                      <div className="text-xs font-mono-tabular text-[var(--accent-emerald)] font-bold mt-2">
                        → Est. impact: {action.impact_range}
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ol>

          {/* Collapse any unaffordable plan suggestions under "Later, when you can" */}
          {laterActions.length > 0 && (
            <details className="rounded-2xl border-[1.5px] border-[var(--retro-border)] bg-[var(--retro-card-alt)] p-4">
              <summary className="min-h-[44px] flex items-center justify-between text-sm font-extrabold text-[var(--retro-ink)] cursor-pointer list-none retro-display">
                <span>
                  {dict.badges.laterWhenYouCan} ({laterActions.length})
                </span>
                <ChevronDown className="w-4 h-4" />
              </summary>
              <p className="text-xs text-[var(--retro-muted)] mb-3">{dict.plan.laterSubnote}</p>
              <ol className="space-y-3">
                {laterActions.map((action, idx) => {
                  const done = completedIds.includes(action.id);
                  return (
                    <li
                      key={action.id}
                      className="p-3 rounded-xl border-[1.5px] border-[var(--retro-border)] bg-[var(--retro-card)]"
                    >
                      <button
                        type="button"
                        onClick={() => onToggleAction(action.id)}
                        className="w-full min-h-[44px] text-left flex items-start gap-3 cursor-pointer"
                        aria-pressed={done}
                      >
                        <span className="retro-step-num text-lg text-[var(--retro-muted)] mt-0.5">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <div>
                          <div className="text-[11px] font-mono-tabular text-[var(--retro-muted)]">
                            {action.time} ·{' '}
                            {action.cost_tier === 'low' ? dict.badges.low : dict.badges.medium}
                          </div>
                          <div className="retro-display text-sm font-bold text-[var(--retro-ink)] mt-0.5">
                            {action.title}
                          </div>
                          <p className="text-xs text-[var(--retro-ink-soft)] mt-0.5">
                            {action.why}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </details>
          )}
        </section>

        {/* Serrated Typewriter Impact Receipt & Folded Yellow Sticky-Note Tomorrow Tip (Screenshot 2) */}
        <aside className="md:col-span-5 space-y-6">
          <section className="retro-receipt p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b-[1.5px] border-dashed border-[var(--retro-border)]">
              <h2 className="text-lg font-extrabold text-[var(--retro-ink)]">
                {dict.plan.impactReceipt}
              </h2>
              <span className="retro-highlight-bar text-[11px]">{locationTime}</span>
            </div>

            <div className="space-y-4 py-1">
              <div>
                <div className="flex items-baseline justify-between text-xs mb-1.5">
                  <span className="text-[var(--retro-ink)] font-bold">
                    ■ {dict.plan.beforeLabel}
                  </span>
                  <span className="font-mono-tabular font-bold text-[var(--retro-ink)]">
                    {simulatedReceipt.baselineAvg24hPm25} µg/m³
                  </span>
                </div>
                <div className="h-4 rounded-full bg-[var(--retro-card-alt)] overflow-hidden border-[1.5px] border-[var(--retro-border)]">
                  <div className="h-full bg-rose-600" style={{ width: `${basePctWidth}%` }} />
                </div>
              </div>

              <div>
                <div className="flex items-baseline justify-between text-xs mb-1.5">
                  <span className="text-[var(--retro-ink)] font-bold">
                    ● {dict.plan.afterLabel}
                  </span>
                  <span className="font-mono-tabular font-bold text-[var(--accent-emerald)]">
                    {simulatedReceipt.plannedAvg24hPm25.low}–
                    {simulatedReceipt.plannedAvg24hPm25.high} µg/m³
                  </span>
                </div>
                <div className="h-4 rounded-full bg-[var(--retro-card-alt)] relative overflow-hidden border-[1.5px] border-[var(--retro-border)]">
                  <div className="h-full bg-emerald-600" style={{ width: `${planMidWidth}%` }} />
                  <div
                    className="absolute top-1/2 -translate-y-1/2 h-2 bg-[#111111] dark:bg-white rounded-full"
                    style={{
                      left: `${planLowWidth}%`,
                      width: `${Math.max(3, planHighWidth - planLowWidth)}%`,
                    }}
                    title="Low–high uncertainty range"
                  />
                </div>
                <div className="flex justify-between text-[11px] text-[var(--retro-muted)] mt-1.5">
                  <span>{dict.plan.whoNote}</span>
                  <span>Bar = low–high range</span>
                </div>
              </div>
            </div>

            <div className="retro-dashed-rule pt-3">
              <p className="text-xs sm:text-sm text-[var(--retro-ink)] leading-relaxed">
                &ldquo;{plan.receipt_summary}&rdquo;
              </p>
            </div>

            <div className="retro-dashed-rule pt-3 text-[11px] text-[var(--retro-muted)] font-medium leading-relaxed">
              {dict.plan.medicalNote}
            </div>
          </section>

          <section className="retro-sticky-note p-5 space-y-2">
            <h3 className="text-sm font-extrabold flex items-center gap-1.5 uppercase tracking-wide">
              <Sparkles className="w-4 h-4" />
              {dict.plan.tomorrowTip}
            </h3>
            <div className="border-t border-dashed border-[#111111]/40 pt-2">
              <p className="text-xs sm:text-sm leading-relaxed font-medium">{plan.tomorrow_tip}</p>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
