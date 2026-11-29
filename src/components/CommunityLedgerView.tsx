/**
 * Neighbourhood Clean-Air Ledger tab: combines a personal 24h vs. street-level
 * 30-day collective exposure simulation chart (`PrecisionCharts`), household pledge cards,
 * privacy-safe neighbourhood challenge buckets, WhatsApp share card, and Web Speech read-aloud.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Award,
  BookOpen,
  Check,
  Copy,
  Download,
  MessageCircle,
  Share2,
  Sliders,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { COPY_FEEDBACK_MS } from '../../lib/constants.ts';
import { isCommunityActionKey } from '../lib/assumptions.ts';
import { copyTextToClipboard } from '../lib/browserApis.ts';
import { computeDualLedger } from '../lib/impactEngine.ts';
import type {
  CommunityDemoData,
  DailyPlanResponse,
  HouseholdProfile,
} from '../../lib/types.client.ts';
export type { CommunityDemoData };
import { getSpeechLangCode, type I18nDict } from '../i18n/index.ts';
import { filterPrivacySafeBuckets, SEEDED_NEIGHBOURHOOD_BUCKETS } from '../lib/communityBoard.ts';
import { ConfidenceLineChart, type ConfidencePoint } from './PrecisionCharts.tsx';

interface CommunityLedgerViewProps {
  profile: HouseholdProfile;
  plan: DailyPlanResponse | null;
  completedActionIds: string[];
  community: CommunityDemoData | null;
  joinedPledgeIds: string[];
  onTogglePledge: (pledgeId: string) => void;
  onOpenAssumptions: () => void;
  dataSaver?: boolean;
  dict: I18nDict;
}

/** Renders the Community Clean-Air Ledger dashboard, pledge actions, and share controls. */
export function CommunityLedgerView({
  profile,
  plan,
  completedActionIds,
  community,
  joinedPledgeIds,
  onTogglePledge,
  onOpenAssumptions,
  dataSaver = false,
  dict,
}: CommunityLedgerViewProps) {
  const [neighbours, setNeighbours] = useState(80);
  const [days, setDays] = useState(30);
  const [shareOpen, setShareOpen] = useState(false);
  const [copiedWa, setCopiedWa] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [optedInBucketId, setOptedInBucketId] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const privacyBuckets = useMemo(
    () => filterPrivacySafeBuckets(SEEDED_NEIGHBOURHOOD_BUCKETS, optedInBucketId),
    [optedInBucketId],
  );

  const ledger = useMemo(() => {
    const pledges = community?.pledges ?? [];
    const actionsForLedger = pledges.flatMap((p) => {
      if (!isCommunityActionKey(p.actionKey)) return [];
      const joined = joinedPledgeIds.includes(p.id);
      return [
        {
          actionKey: p.actionKey,
          count: p.participants + (joined ? 1 : 0),
        },
      ];
    });

    return computeDualLedger({
      receipt: plan?.receipt ?? null,
      completedActionCount: completedActionIds.length,
      totalPlanActions: plan?.actions.length ?? 5,
      communityActions:
        actionsForLedger.length > 0
          ? actionsForLedger
          : [{ actionKey: 'no_waste_burning', count: 1 }],
      neighboursCount: neighbours,
      days,
    });
  }, [community, joinedPledgeIds, plan, completedActionIds.length, neighbours, days]);

  const cumulativePoints = useMemo<ConfidencePoint[]>(() => {
    const steps = 10;
    const perDayLow = ledger.communityScaled30DaysKg.low / Math.max(1, days);
    const perDayMid = ledger.communityScaled30DaysKg.mid / Math.max(1, days);
    const perDayHigh = ledger.communityScaled30DaysKg.high / Math.max(1, days);
    const baseTenPerDayMid = (perDayMid / Math.max(1, neighbours)) * 10;

    return Array.from({ length: steps + 1 }, (_, idx) => {
      const d = Math.round((idx / steps) * days);
      return {
        label: `Day ${d}`,
        baseline: Math.round(baseTenPerDayMid * d * 100) / 100,
        scenarioLow: Math.round(perDayLow * d * 100) / 100,
        scenarioMid: Math.round(perDayMid * d * 100) / 100,
        scenarioHigh: Math.round(perDayHigh * d * 100) / 100,
      };
    });
  }, [ledger, days, neighbours]);

  const totalPledgesSigned = useMemo(() => {
    if (!community) return 0;
    return community.pledges.reduce(
      (sum, p) => sum + p.participants + (joinedPledgeIds.includes(p.id) ? 1 : 0),
      0,
    );
  }, [community, joinedPledgeIds]);

  const goalPct = community
    ? Math.min(100, Math.round((totalPledgesSigned / community.collectiveGoalPledges) * 100))
    : 0;

  // Static reviewed EN/HI/BN WhatsApp card text (zero LLM free text — only reviewed static strings + impactEngine numbers)
  const whatsappText = useMemo(() => {
    const avoidedLow = plan?.receipt.avoidedDoseUgm3h.low ?? 0;
    const avoidedHigh = plan?.receipt.avoidedDoseUgm3h.high ?? 0;
    return [
      `*${dict.whatsapp.cardTitle} — ${profile.city}*`,
      `${dict.whatsapp.scoreLine}: ${ledger.personal.cleanAirScore}/100`,
      `${dict.whatsapp.exposureLine}: ${avoidedLow}–${avoidedHigh} µg/m³-hours`,
      `${dict.whatsapp.communityLine} (${neighbours} × ${days}d): ${ledger.communityScaled30DaysGrams.low.toFixed(0)}–${ledger.communityScaled30DaysGrams.high.toFixed(0)} g PM2.5 | ${ledger.communityScaled30DaysCo2Kg.low}–${ledger.communityScaled30DaysCo2Kg.high} kg CO₂`,
      dict.whatsapp.footerLine,
    ].join('\n');
  }, [dict.whatsapp, profile.city, ledger, plan, neighbours, days]);

  useEffect(() => {
    if (!shareOpen || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const renderCard = async () => {
      const W = 720;
      const H = 450;
      canvas.width = W;
      canvas.height = H;

      const grad = ctx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, '#EAF3FC');
      grad.addColorStop(1, '#F5F1FA');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#CBD8E6';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(24, 24, W - 48, H - 48, 22);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#0369A1';
      ctx.fillRect(48, 52, 48, 4);

      ctx.fillStyle = '#334155';
      ctx.font = '700 13px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        `${dict.whatsapp.cardTitle.toUpperCase()} · ${profile.city.toUpperCase()}`,
        48,
        78,
      );

      ctx.fillStyle = '#0F172A';
      ctx.font = '700 50px "JetBrains Mono", monospace';
      ctx.fillText(`${ledger.personal.cleanAirScore}`, 48, 146);
      ctx.fillStyle = '#475569';
      ctx.font = '600 17px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(`/ 100 ${dict.whatsapp.scoreLine}`, 156, 142);

      const avoidedLow = plan?.receipt.avoidedDoseUgm3h.low ?? 0;
      const avoidedHigh = plan?.receipt.avoidedDoseUgm3h.high ?? 0;
      ctx.fillStyle = '#047857';
      ctx.font = '700 22px "JetBrains Mono", monospace';
      ctx.fillText(`${avoidedLow}–${avoidedHigh} µg/m³-hours avoided`, 48, 198);

      ctx.fillStyle = '#1E293B';
      ctx.font = '500 14px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        `${neighbours} × ${days}d: ${ledger.communityScaled30DaysKg.low}–${ledger.communityScaled30DaysKg.high} kg PM2.5 · ${ledger.communityScaled30DaysCo2Kg.low}–${ledger.communityScaled30DaysCo2Kg.high} kg CO₂`,
        48,
        234,
      );

      const dots = 20;
      const filled = Math.round((ledger.personal.cleanAirScore / 100) * dots);
      for (let i = 0; i < dots; i++) {
        ctx.fillStyle = i < filled ? '#047857' : '#CBD5E1';
        ctx.beginPath();
        ctx.roundRect(48 + i * 22, 266, 16, 16, 4);
        ctx.fill();
      }

      ctx.fillStyle = '#475569';
      ctx.font = '500 12px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(dict.whatsapp.footerLine, 48, 366);
      ctx.fillText(
        'Weather data by Open-Meteo.com · (c) OpenStreetMap contributors · OpenAQ',
        48,
        390,
      );

      try {
        const shareUrl =
          typeof window !== 'undefined' ? window.location.origin : 'https://airally.app';
        const qrDataUrl = await QRCode.toDataURL(shareUrl, {
          width: 126,
          margin: 1,
          color: { dark: '#0F172A', light: '#FFFFFF' },
        });
        const qrImg = new Image();
        qrImg.onload = () => {
          ctx.fillStyle = '#FFFFFF';
          ctx.strokeStyle = '#CBD8E6';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(W - 178, 262, 134, 134, 12);
          ctx.fill();
          ctx.stroke();
          ctx.drawImage(qrImg, W - 174, 266, 126, 126);
        };
        qrImg.src = qrDataUrl;
      } catch {
        // skip QR if unavailable
      }
    };

    renderCard();
  }, [shareOpen, ledger, profile.city, neighbours, days, plan, dict.whatsapp]);

  const handleDownloadCard = () => {
    if (!canvasRef.current) return;
    const link = document.createElement('a');
    link.download = `airally-clean-air-day-${profile.pincode || 'local'}.png`;
    link.href = canvasRef.current.toDataURL('image/png');
    link.click();
  };

  const handleCopyWhatsApp = async () => {
    const copied = await copyTextToClipboard(whatsappText);
    if (copied) {
      setCopiedWa(true);
      setTimeout(() => setCopiedWa(false), COPY_FEEDBACK_MS);
    }
  };

  const handleSpeakSummary = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(whatsappText.replace(/\*/g, ''));
    u.lang = getSpeechLangCode(profile.language);
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(u);
  };

  return (
    <div className="retro-editorial-scope space-y-6">
      <div className="retro-card p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--retro-ink)]">
              {dict.community.title}
            </h1>
            <span className="retro-highlight-bar text-xs">{dict.badges.simulatedCommunity}</span>
          </div>
          <p className="text-xs sm:text-sm text-[var(--retro-ink-soft)]">
            Community grams PM2.5 and kg CO₂ come strictly from per-action factors × pledge counts
            in <code className="font-mono-tabular font-bold">impactEngine.ts</code> (low / mid /
            high ranges).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="retro-btn retro-btn-lilac text-xs whitespace-nowrap"
          >
            <span>{dict.community.shareCard}</span>
            <span className="retro-btn-circle">
              <Share2 className="w-3.5 h-3.5" />
            </span>
          </button>
          <button
            type="button"
            onClick={handleSpeakSummary}
            className={`retro-btn text-xs whitespace-nowrap ${speaking ? 'retro-btn-obsidian' : ''}`}
          >
            <span>{speaking ? dict.plan.stopAudio : dict.plan.listenPlan}</span>
            <span className="retro-btn-circle">
              {speaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </span>
          </button>
        </div>
      </div>

      {/* DUAL LEDGER SCENARIO SIMULATOR (Lilac Control Card + Serrated Receipt Cumulative Panel) */}
      <section className="grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch">
        <div className="md:col-span-4 retro-card-lilac p-5 flex flex-col justify-between space-y-5">
          <div className="space-y-5">
            <div className="flex items-center justify-between pb-3 border-b-[1.5px] border-[#111111]">
              <h2 className="text-lg font-extrabold text-[#111111] flex items-center gap-2">
                <Sliders className="w-4 h-4" />
                Adjust Assumptions
              </h2>
              <button
                type="button"
                onClick={onOpenAssumptions}
                className="min-h-[36px] px-2.5 rounded-full bg-white border-[1.5px] border-[#111111] text-xs font-extrabold text-[#111111] inline-flex items-center gap-1 cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" /> Factors
              </button>
            </div>

            <div className="space-y-2 bg-white/85 rounded-2xl p-3.5 border-[1.5px] border-[#111111] text-[#111111]">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="neighbours-slider" className="retro-display font-extrabold">
                  Neighbours participating
                </label>
                <span className="retro-highlight-bar text-xs">{neighbours} families</span>
              </div>
              <input
                id="neighbours-slider"
                type="range"
                min={1}
                max={500}
                step={1}
                value={neighbours}
                onChange={(e) => setNeighbours(Number(e.target.value))}
                className="airally-slider"
              />
              <div className="flex justify-between text-[11px] font-mono-tabular font-bold text-[#111111]/75">
                <span>1</span>
                <span>100</span>
                <span>250</span>
                <span>500</span>
              </div>
            </div>

            <div className="space-y-2 bg-white/85 rounded-2xl p-3.5 border-[1.5px] border-[#111111] text-[#111111]">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="days-slider" className="retro-display font-extrabold">
                  Forecast horizon (days)
                </label>
                <span className="retro-highlight-bar text-xs">{days} days</span>
              </div>
              <input
                id="days-slider"
                type="range"
                min={7}
                max={90}
                step={1}
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
                className="airally-slider"
              />
              <div className="flex justify-between text-[11px] font-mono-tabular font-bold text-[#111111]/75">
                <span>7d</span>
                <span>30d</span>
                <span>60d</span>
                <span>90d</span>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-3.5 border-[1.5px] border-[#111111] text-[#111111] space-y-2">
              <div className="retro-display text-xs font-extrabold uppercase tracking-wide pb-1.5 border-b border-dashed border-[#111111]/35">
                {dict.community.personalTitle}
              </div>
              <div className="flex justify-between text-xs">
                <span className="font-medium">Avoided (checked steps)</span>
                <span className="font-mono-tabular font-extrabold text-emerald-800">
                  {ledger.personal.avoidedDoseUgm3h.low}–{ledger.personal.avoidedDoseUgm3h.high}{' '}
                  µg/m³·h
                </span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="font-medium">Clean Air Score</span>
                <span className="font-mono-tabular font-extrabold">
                  {ledger.personal.cleanAirScore} / 100
                </span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="font-medium">Active pledges joined</span>
                <span className="font-mono-tabular font-extrabold">{joinedPledgeIds.length}</span>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-[#111111] font-medium leading-relaxed pt-3 border-t border-dashed border-[#111111]/45">
            {ledger.communicationAidNote}
          </p>
        </div>

        <div className="md:col-span-8 retro-receipt p-5 flex flex-col justify-between space-y-5">
          <div className="pb-3 border-b-[1.5px] border-dashed border-[var(--retro-border)]">
            <h2 className="text-lg font-extrabold text-[var(--retro-ink)]">
              {days}-Day Cumulative PM2.5 Avoided: 10-Home Baseline vs. {neighbours} Neighbours
            </h2>
            <p className="text-xs text-[var(--retro-muted)] mt-0.5">
              Illustrative per-action emission factors × pledge counts (hatched band = low–high
              range)
            </p>
          </div>

          {dataSaver ? (
            <div className="retro-sticky-note p-4 text-xs">
              <strong className="retro-display font-extrabold">Data-Saver Mode active:</strong>{' '}
              Large cumulative chart skipped. Use the KPI tiles below for exact {days}-day PM2.5 and
              CO₂ ranges.
            </div>
          ) : (
            <ConfidenceLineChart
              points={cumulativePoints}
              unit="kg"
              baselineLabel="10-Home Baseline"
              scenarioLabel={`${neighbours} Neighbours (Mid)`}
              bandLabel="Low–High Factor Band"
            />
          )}

          {/* 3 Tactile KPI Tiles: Paper Daily PM2.5, Stark Obsidian Scaled PM2.5, Paper Scaled CO2 */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="kpi-tile p-4 space-y-1">
              <div className="text-[11px] font-bold uppercase text-[var(--retro-muted)]">
                Daily Circle PM2.5 ({dict.badges.illustrative})
              </div>
              <div className="text-xl font-extrabold font-mono-tabular text-[var(--retro-ink)]">
                {ledger.communityDailyGrams.low.toFixed(0)}–
                {ledger.communityDailyGrams.high.toFixed(0)} g
              </div>
              <div className="text-[11px] text-[var(--retro-muted)]">
                Mid {ledger.communityDailyGrams.mid.toFixed(0)} g/day · CO₂{' '}
                {ledger.communityDailyCo2Kg.mid.toFixed(1)} kg/d
              </div>
            </div>

            <div className="retro-card-obsidian p-4 space-y-1">
              <div className="text-[11px] font-bold uppercase text-slate-300">
                {days}d PM2.5 ({neighbours} homes)
              </div>
              <div className="text-xl font-extrabold font-mono-tabular text-[#f3fa8e]">
                {ledger.communityScaled30DaysKg.low}–{ledger.communityScaled30DaysKg.high} kg
              </div>
              <div className="text-[11px] text-white font-semibold">
                Mid {ledger.communityScaled30DaysKg.mid} kg PM2.5 avoided
              </div>
            </div>

            <div className="kpi-tile p-4 space-y-1">
              <div className="text-[11px] font-bold uppercase text-[var(--retro-muted)]">
                {days}d CO₂ Avoided ({neighbours} homes)
              </div>
              <div className="text-xl font-extrabold font-mono-tabular text-[var(--retro-ink)]">
                {ledger.communityScaled30DaysCo2Kg.low}–{ledger.communityScaled30DaysCo2Kg.high} kg
              </div>
              <div className="text-[11px] text-[var(--retro-muted)]">
                Mid {ledger.communityScaled30DaysCo2Kg.mid} kg CO₂ ({dict.badges.illustrative})
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* PIN-CODE PLEDGES + COLLECTIVE GOAL BAR */}
      {community && (
        <section className="retro-card p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 pb-3 border-b-[1.5px] border-[var(--retro-border)]">
            <div>
              <h2 className="text-lg font-extrabold text-[var(--retro-ink)] flex items-center gap-2">
                <Users className="w-4 h-4" />
                {community.groupName}
              </h2>
              <p className="text-xs text-[var(--retro-muted)] mt-0.5">
                {community.simulatedNotice}
              </p>
            </div>
            <div className="retro-highlight-bar text-xs shrink-0">
              {totalPledgesSigned} / {community.collectiveGoalPledges} pledges ({goalPct}%)
            </div>
          </div>

          <div className="h-4 rounded-full bg-[var(--retro-card-alt)] border-[1.5px] border-[var(--retro-border)] overflow-hidden">
            <div
              className="h-full bg-[#b287f5] border-r-[1.5px] border-[#111111]"
              style={{ width: `${goalPct}%` }}
            />
          </div>

          <div className="space-y-3">
            {community.pledges.map((pledge) => {
              const joined = joinedPledgeIds.includes(pledge.id);
              const count = pledge.participants + (joined ? 1 : 0);
              return (
                <div
                  key={pledge.id}
                  className="kpi-tile p-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--retro-muted)]">
                      <span className="retro-highlight-bar text-[10px]">{dict.badges.free}</span>
                      <span className="font-mono-tabular font-bold text-[var(--retro-ink)]">
                        {count}/{pledge.goalParticipants} households
                      </span>
                    </div>
                    <h3 className="text-base font-extrabold text-[var(--retro-ink)]">
                      {pledge.title}
                    </h3>
                    <p className="text-xs text-[var(--retro-ink-soft)]">{pledge.description}</p>
                    <p className="text-[11px] text-[var(--retro-muted)]">{pledge.recentNote}</p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onTogglePledge(pledge.id)}
                    aria-pressed={joined}
                    className={`retro-btn text-xs whitespace-nowrap shrink-0 ${
                      joined ? 'retro-btn-lilac' : ''
                    }`}
                  >
                    <span>{joined ? dict.community.pledgedBtn : dict.community.pledgeBtn}</span>
                    <span className="retro-btn-circle">
                      {joined ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <span className="text-xs font-bold leading-none">+</span>
                      )}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* LEADERBOARD (Numbered 01 / 02 / 03 Print Card) + WEEKLY CHALLENGES */}
      {community && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
          <section className="md:col-span-6 retro-card p-5">
            <div className="pb-3 border-b-[1.5px] border-[var(--retro-border)]">
              <h2 className="text-lg font-extrabold text-[var(--retro-ink)] flex items-center gap-2">
                <Award className="w-4 h-4" />
                {dict.community.leaderboard}
              </h2>
              <p className="text-xs text-[var(--retro-muted)] mt-0.5">
                {dict.badges.simulatedCommunity} · weekly building &amp; school averages
              </p>
            </div>
            <div className="mt-4 divide-y-[1.5px] divide-[var(--retro-border)] border-[1.5px] border-[var(--retro-border)] rounded-2xl overflow-hidden bg-[var(--retro-card)]">
              {community.leaderboard.map((row, idx) => (
                <div
                  key={row.id}
                  className={`p-3.5 flex items-center justify-between gap-3 ${
                    idx === 0 ? 'bg-[#f3fa8e]/45 dark:bg-[#b287f5]/15' : ''
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span className="retro-step-num text-2xl text-[var(--retro-ink)] shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0">
                      <div className="retro-display text-sm font-extrabold text-[var(--retro-ink)] truncate">
                        {row.name}
                      </div>
                      <div className="text-[11px] text-[var(--retro-muted)]">
                        {row.type} · {row.households} households · {row.weeklyActions} actions
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-lg font-extrabold font-mono-tabular text-[var(--retro-ink)]">
                      {row.avgScore}
                    </div>
                    <div className="text-[10px] uppercase text-[var(--retro-muted)]">Avg score</div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="md:col-span-6 retro-card p-5">
            <div className="pb-3 border-b-[1.5px] border-[var(--retro-border)]">
              <h2 className="text-lg font-extrabold text-[var(--retro-ink)]">
                {dict.community.challenges}
              </h2>
              <p className="text-xs text-[var(--retro-muted)] mt-0.5">
                3 seasonal community sprints ({dict.badges.simulatedCommunity})
              </p>
            </div>
            <div className="mt-4 space-y-3">
              {community.challenges.map((ch) => {
                const pct = Math.min(100, Math.round((ch.progress / ch.target) * 100));
                return (
                  <div key={ch.id} className="kpi-tile p-4 space-y-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-sm font-extrabold text-[var(--retro-ink)]">{ch.title}</h3>
                      <span className="retro-highlight-bar text-[11px] shrink-0">
                        {ch.progress}/{ch.target} ({pct}%)
                      </span>
                    </div>
                    <p className="text-xs text-[var(--retro-ink-soft)]">{ch.subtitle}</p>
                    <div className="h-3 rounded-full bg-[var(--retro-card)] border-[1.5px] border-[var(--retro-border)] overflow-hidden">
                      <div className="h-full bg-[#b287f5]" style={{ width: `${pct}%` }} />
                    </div>
                    <p className="text-[11px] text-[var(--retro-muted)]">{ch.rewardNote}</p>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* OPT-IN PRIVACY-PRESERVING COMMUNITY ACTION BOARD (>= 5 HOUSEHOLDS K-ANONYMITY THRESHOLD) */}
      <section data-testid="community-action-board" className="retro-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b-[1.5px] border-[var(--retro-border)]">
          <div>
            <h2 className="text-lg font-extrabold text-[var(--retro-ink)]">
              Neighbourhood Action Board (Opt-In Aggregate Only)
            </h2>
            <p className="text-xs text-[var(--retro-muted)] mt-0.5">
              Neighbourhood-level buckets only — zero names, exact addresses, or health details.
              Figures appear only when at least 5 households contribute.
            </p>
          </div>
          <span className="retro-highlight-bar text-xs">k ≥ 5 Privacy Rule</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {privacyBuckets.map((bucket) => {
            const joined = optedInBucketId === bucket.id;
            return (
              <div
                key={bucket.id}
                data-testid={`board-bucket-${bucket.id}`}
                className="kpi-tile p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--retro-muted)]">
                    {bucket.bucketLabel}
                  </div>
                  <h3 className="text-base font-extrabold text-[var(--retro-ink)] leading-snug">
                    {bucket.goalTitle}
                  </h3>
                  <div className="text-xs font-mono-tabular font-bold text-[var(--retro-ink)]">
                    {bucket.displayCountText}
                  </div>
                  {bucket.displayProgressPct !== null ? (
                    <div className="space-y-1.5 pt-1">
                      <div className="h-3 rounded-full bg-[var(--retro-card)] border-[1.5px] border-[var(--retro-border)] overflow-hidden">
                        <div
                          className="h-full bg-emerald-600"
                          style={{ width: `${bucket.displayProgressPct}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-[var(--retro-muted)] font-mono-tabular">
                        {bucket.displayActionsText} · {bucket.displayProgressPct}% of goal
                      </div>
                    </div>
                  ) : (
                    <div className="retro-sticky-note p-2.5 text-[11px] font-bold mt-2">
                      Aggregate count suppressed until ≥ 5 households join.
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  aria-pressed={joined}
                  onClick={() => setOptedInBucketId(joined ? null : bucket.id)}
                  className={`retro-btn w-full text-xs ${joined ? 'retro-btn-obsidian' : ''}`}
                >
                  {joined ? 'Opted In (Anonymous)' : 'Opt In Anonymously'}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* SHAREABLE PNG + STATIC REVIEWED EN/HI/BN WHATSAPP CARD MODAL */}
      {shareOpen && (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/click-events-have-key-events -- backdrop click dismiss; explicit keyboard Close button inside
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Share My Clean Air Day & WhatsApp Card"
          onClick={() => setShareOpen(false)}
        >
          {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events -- stopPropagation prevents backdrop close when interacting inside modal */}
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto retro-card p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b-[1.5px] border-[var(--retro-border)]">
              <h2 className="text-lg font-extrabold text-[var(--retro-ink)]">
                {dict.whatsapp.cardTitle} — PNG &amp; WhatsApp
              </h2>
              <button
                type="button"
                onClick={() => setShareOpen(false)}
                className="retro-btn min-w-[44px] px-0"
                aria-label="Close share dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <canvas
              ref={canvasRef}
              className="w-full rounded-xl border-[1.5px] border-[var(--retro-border)]"
            />

            {/* Static, Reviewed EN/HI/BN WhatsApp Card */}
            <div className="kpi-tile p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="retro-display text-xs font-extrabold text-[var(--retro-ink)] flex items-center gap-1.5">
                  <MessageCircle className="w-4 h-4" />
                  WhatsApp Card (Reviewed static {profile.language.toUpperCase()} strings)
                </span>
                <button
                  type="button"
                  onClick={handleCopyWhatsApp}
                  className="retro-btn retro-btn-lilac text-xs"
                >
                  {copiedWa ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {copiedWa ? dict.whatsapp.copied : dict.whatsapp.copyBtn}
                </button>
              </div>
              <pre className="whitespace-pre-wrap text-xs font-mono-tabular text-[var(--retro-ink)] bg-[var(--retro-card)] border-[1.5px] border-dashed border-[var(--retro-border)] rounded-lg p-3 leading-relaxed">
                {whatsappText}
              </pre>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-[var(--retro-muted)]">
                Numbers come exclusively from{' '}
                <code className="font-mono-tabular font-bold">impactEngine.ts</code>.
              </p>
              <button
                type="button"
                onClick={handleDownloadCard}
                className="retro-btn retro-btn-obsidian text-sm"
              >
                <span>Download PNG</span>
                <span className="retro-btn-circle">
                  <Download className="w-3.5 h-3.5" />
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
