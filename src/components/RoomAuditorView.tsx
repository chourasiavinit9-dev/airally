/**
 * Indoor Room Auditor tab: analyzes an uploaded room photo (via Gemini/Anthropic vision) or
 * built-in sample Indian room hotspots to score indoor PM2.5 risk and recommend Free/DIY/Upgrade fixes.
 */
import { useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  Lock,
  Sparkles,
  Upload,
} from 'lucide-react';
import type {
  CostTier,
  HackEntry,
  HouseholdProfile,
  RoomAuditResponse,
} from '../../lib/types.client.ts';
import demoBedroomImg from '../assets/images/demo_room_bedroom_1795800425622.jpg';

function isRoomAuditResponse(data: unknown): data is RoomAuditResponse {
  if (typeof data !== 'object' || data === null) return false;
  const candidate = data as Record<string, unknown>;
  return (
    typeof candidate.risk_score === 'number' &&
    typeof candidate.risk_label === 'string' &&
    Array.isArray(candidate.features) &&
    typeof candidate.fixes === 'object' &&
    candidate.fixes !== null
  );
}
import demoKitchenImg from '../assets/images/demo_room_kitchen_1795800423367.jpg';
import type { I18nDict } from '../i18n/index.ts';
import { ArcRiskGauge } from './PrecisionCharts.tsx';

interface RoomAuditorViewProps {
  profile: HouseholdProfile;
  dict: I18nDict;
}

interface DemoHotspotCoord {
  featureId: string;
  xPct: number;
  yPct: number;
}

/**
 * Hand-placed hotspot coordinates strictly for the two illustrated demo room assets.
 * Real uploaded photos NEVER receive pixel-precise coordinate claims.
 */
const DEMO_ROOM_ASSETS: Record<
  'kitchen_smog' | 'bedroom_smog',
  {
    src: string;
    alt: string;
    hotspots: DemoHotspotCoord[];
  }
> = {
  kitchen_smog: {
    src: demoKitchenImg,
    alt: 'Illustrated demo urban kitchen with gas stove, wall fan, wooden grille window, and ceramic tile floor',
    hotspots: [
      { featureId: 'gas_stove_no_hood', xPct: 27, yPct: 59 },
      { featureId: 'window_gap', xPct: 70, yPct: 29 },
      { featureId: 'existing_fan', xPct: 43, yPct: 16 },
      { featureId: 'hard_floor', xPct: 68, yPct: 88 },
    ],
  },
  bedroom_smog: {
    src: demoBedroomImg,
    alt: 'Illustrated demo urban bedroom with mosquito coil on nightstand, sliding window, heavy curtains, and pedestal fan',
    hotspots: [
      { featureId: 'incense', xPct: 18, yPct: 67 },
      { featureId: 'window_gap', xPct: 65, yPct: 36 },
      { featureId: 'heavy_curtains', xPct: 84, yPct: 44 },
      { featureId: 'existing_fan', xPct: 92, yPct: 66 },
    ],
  },
};

function isTierAffordable(tier: CostTier, budget: HouseholdProfile['budgetTier']): boolean {
  if (tier === 'free') return true;
  if (tier === 'low') return budget === '500' || budget === '5000';
  return budget === '5000';
}

async function resizeImageClientSide(file: File): Promise<Blob> {
  if (!['image/jpeg', 'image/png'].includes(file.type)) {
    throw new Error('Please choose a JPG or PNG photo.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Photo must be 5 MB or smaller.');
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxEdge = 1280;
      let { width, height } = img;
      if (width > maxEdge || height > maxEdge) {
        if (width >= height) {
          height = Math.round((height * maxEdge) / width);
          width = maxEdge;
        } else {
          width = Math.round((width * maxEdge) / height);
          height = maxEdge;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob) reject(new Error('Failed to resize image.'));
          else resolve(blob);
        },
        file.type === 'image/png' ? 'image/png' : 'image/jpeg',
        0.84,
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not read the selected image file.'));
    };
    img.src = objectUrl;
  });
}

/** Renders the Indoor Room Auditor view with sample hotspots, photo upload, and tiered fix lists. */
export function RoomAuditorView({ profile, dict }: RoomAuditorViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [result, setResult] = useState<RoomAuditResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'free' | 'diy' | 'upgrade'>('free');
  const [selectedFeatureId, setSelectedFeatureId] = useState<string | null>(null);

  const submitPhoto = async (file: File) => {
    setError(null);
    setLoading(true);
    setSelectedFeatureId(null);
    try {
      const resizedBlob = await resizeImageClientSide(file);
      const localPreview = URL.createObjectURL(resizedBlob);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return localPreview;
      });

      const formData = new FormData();
      formData.append('photo', resizedBlob, file.type === 'image/png' ? 'room.png' : 'room.jpg');

      const resp = await fetch('/api/room-audit', { method: 'POST', body: formData });
      const data: unknown = await resp.json();
      if (!resp.ok) {
        const errMsg =
          typeof data === 'object' &&
          data !== null &&
          'error' in data &&
          typeof data.error === 'string'
            ? data.error
            : 'Room audit failed.';
        throw new Error(errMsg);
      }
      if (!isRoomAuditResponse(data)) throw new Error('Unexpected response shape from room audit.');
      setResult(data);
      setActiveTab('free');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to audit photo.');
    } finally {
      setLoading(false);
    }
  };

  const runDemoSample = async (sampleId: 'kitchen_smog' | 'bedroom_smog') => {
    setError(null);
    setLoading(true);
    setSelectedFeatureId(null);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    try {
      const resp = await fetch('/api/room-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sampleId }),
      });
      const data: unknown = await resp.json();
      if (!resp.ok) {
        const errMsg =
          typeof data === 'object' &&
          data !== null &&
          'error' in data &&
          typeof data.error === 'string'
            ? data.error
            : 'Sample audit failed.';
        throw new Error(errMsg);
      }
      if (!isRoomAuditResponse(data))
        throw new Error('Unexpected response shape from sample audit.');
      const parsed = data;
      setResult(parsed);
      setSelectedFeatureId(parsed.features[0]?.feature_id ?? null);
      setActiveTab('free');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sample audit failed.');
    } finally {
      setLoading(false);
    }
  };

  const activeFixes: HackEntry[] = result ? result.fixes[activeTab] : [];
  const affordableTabFixes = activeFixes.filter((h) =>
    isTierAffordable(h.cost_tier, profile.budgetTier),
  );
  const laterTabFixes = activeFixes.filter(
    (h) => !isTierAffordable(h.cost_tier, profile.budgetTier),
  );

  const riskTone = !result
    ? 'moderate'
    : result.risk_score <= 3
      ? 'safe'
      : result.risk_score <= 5
        ? 'moderate'
        : result.risk_score <= 7
          ? 'high'
          : 'severe';

  const demoAsset =
    result &&
    result.analysis_mode === 'demo_hotspots' &&
    result.sample_id &&
    (result.sample_id === 'kitchen_smog' || result.sample_id === 'bedroom_smog')
      ? DEMO_ROOM_ASSETS[result.sample_id]
      : null;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            {dict.room.title}
          </h1>
          <span className="text-xs font-medium text-[var(--text-muted)]">
            AirAlly › Allowlisted Vision Audit · Zero Photo Storage
          </span>
        </div>
        <p className="text-sm text-[var(--text-secondary)] max-w-2xl leading-relaxed">
          {dict.room.subtitle}
        </p>
      </div>

      {/* Upload & Illustrated Demo Bar (44px+ tap targets) */}
      <section className="frosted-panel rounded-2xl p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-2 text-xs text-[var(--accent-emerald)] font-semibold">
            <Lock className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{dict.room.privacy}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) submitPhoto(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={loading}
              className="min-h-[44px] px-5 rounded-xl bg-sky-700 hover:bg-sky-600 text-white font-semibold text-sm flex items-center gap-2 whitespace-nowrap cursor-pointer transition-colors"
            >
              <Camera className="w-4 h-4" />
              {loading ? 'Auditing room…' : dict.room.uploadCta}
            </button>
            <button
              type="button"
              onClick={() => runDemoSample('kitchen_smog')}
              disabled={loading}
              className="min-h-[44px] px-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--accent-sky)] text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--accent-sky)]" />
              {dict.room.tryKitchen}
            </button>
            <button
              type="button"
              onClick={() => runDemoSample('bedroom_smog')}
              disabled={loading}
              className="min-h-[44px] px-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--accent-sky)] text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--accent-sky)]" />
              {dict.room.tryBedroom}
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-4 p-3.5 rounded-xl bg-red-500/10 border border-red-600/40 text-xs text-red-700 dark:text-red-400 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
          <div className="md:col-span-5 h-72 rounded-2xl frosted-panel animate-pulse" />
          <div className="md:col-span-7 h-72 rounded-2xl frosted-panel animate-pulse" />
        </div>
      )}

      {!loading && !result && (
        <div className="frosted-panel border-dashed rounded-2xl p-8 sm:p-10 text-center space-y-3">
          <Upload className="w-8 h-8 text-[var(--text-muted)] mx-auto" />
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            Try an illustrated demo room with interactive hotspots, or upload your own room photo
          </h2>
          <p className="text-xs text-[var(--text-secondary)] max-w-lg mx-auto leading-relaxed">
            Demo rooms show hand-placed hotspots on illustrated rooms. Real photo uploads return a
            ranked list of allowlisted visible features with zero pixel-coordinate claims, and
            photos are discarded from RAM immediately.
          </p>
        </div>
      )}

      {!loading && result && (
        <div className="space-y-6">
          {/* DEMO ROOM ILLUSTRATED ASSET WITH HAND-PLACED HOTSPOTS */}
          {demoAsset && (
            <section className="frosted-panel rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-[var(--text-primary)]">
                    Illustrated Demo Room — Interactive Hotspots
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Tap any numbered pin to inspect that visible feature. (Demo sample · hand-placed
                    pins)
                  </p>
                </div>
                <span className="text-[11px] font-mono-tabular font-bold px-2.5 py-0.5 rounded-md border bg-amber-500/15 border-amber-700/40 text-amber-900 dark:text-amber-300">
                  {dict.badges.demo} · Illustrated Asset
                </span>
              </div>

              <div className="relative w-full overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                <img
                  src={demoAsset.src}
                  alt={demoAsset.alt}
                  className="w-full h-auto block select-none"
                />
                {result.features.map((feat, idx) => {
                  const coord = demoAsset.hotspots.find((h) => h.featureId === feat.feature_id);
                  if (!coord) return null;
                  const isSelected = selectedFeatureId === feat.feature_id;
                  const isRisk = feat.direction === 'risk';
                  return (
                    <button
                      key={feat.feature_id}
                      type="button"
                      onClick={() => setSelectedFeatureId(feat.feature_id)}
                      style={{ left: `${coord.xPct}%`, top: `${coord.yPct}%` }}
                      className={`absolute -translate-x-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center cursor-pointer focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-sky-600`}
                      aria-label={`Hotspot ${idx + 1}: ${feat.label} (${isRisk ? 'Risk' : 'Helpful asset'})`}
                      aria-pressed={isSelected}
                    >
                      <span
                        className={`px-2.5 py-1 rounded-full text-xs font-mono-tabular font-bold shadow-lg border-2 flex items-center gap-1 whitespace-nowrap ${
                          isRisk
                            ? isSelected
                              ? 'bg-red-700 text-white border-white scale-110'
                              : 'bg-amber-600 text-white border-white'
                            : isSelected
                              ? 'bg-emerald-700 text-white border-white scale-110'
                              : 'bg-teal-700 text-white border-white'
                        }`}
                      >
                        <span aria-hidden="true">{isRisk ? '▲' : '✓'}</span>
                        <span>{idx + 1}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* MAIN 2-COLUMN AUDIT RESULTS (Single column below 768px) */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
            {/* LEFT: Risk Gauge + Findings (Hotspot Cards or Ranked List for real uploads) */}
            <div className="md:col-span-5 space-y-5">
              <section className="frosted-panel rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-[var(--text-primary)]">
                    {dict.room.riskScore}
                  </h2>
                  <span
                    data-testid="room-vision-provider-badge"
                    className="text-xs font-mono-tabular font-semibold text-[var(--text-muted)]"
                  >
                    {result.provider === 'anthropic'
                      ? 'Vision · Anthropic (allowlisted)'
                      : result.provider === 'gemini'
                        ? 'Vision · Gemini (allowlisted)'
                        : `${dict.badges.demo} · ${dict.ai.ruleBased}`}
                  </span>
                </div>

                <ArcRiskGauge
                  value={result.risk_score}
                  max={10}
                  displayValue={`${result.risk_score}/10`}
                  statusLabel={`${result.risk_label} Indoor Risk`}
                  statusTone={riskTone}
                  caption={result.privacy_note}
                  ticks={[0, 2, 4, 6, 8, 10]}
                />

                {/* Real Upload Preview — NO pixel-precise overlay claims */}
                {previewUrl && !demoAsset && (
                  <div className="space-y-1.5">
                    {/* eslint-disable-next-line jsx-a11y/img-redundant-alt -- preserve exact original alt text unchanged */}
                    <img
                      src={previewUrl}
                      alt="Uploaded room photo preview (kept only in local browser tab)"
                      referrerPolicy="no-referrer"
                      className="w-full h-44 object-cover rounded-xl border border-[var(--border-hairline)]"
                    />
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Local browser preview only. Server copy was processed in RAM and discarded.
                      Findings below are a ranked list with no pixel-coordinate claims.
                    </p>
                  </div>
                )}
              </section>

              <section className="frosted-panel rounded-2xl p-5">
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  {demoAsset ? dict.room.hotspots : dict.room.rankedFindings} (
                  {result.features.length})
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Allowlisted visible feature IDs only · ranked by indoor risk impact
                </p>

                <ol className="mt-4 space-y-3">
                  {result.features.map((feat, idx) => {
                    const isHighlighted = selectedFeatureId === feat.feature_id;
                    return (
                      <li
                        key={feat.feature_id}
                        className={`kpi-tile rounded-xl p-3.5 transition-colors ${
                          isHighlighted ? 'ring-2 ring-[var(--accent-sky)]' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span
                            className={`font-bold inline-flex items-center gap-1.5 ${
                              feat.direction === 'risk'
                                ? 'text-[var(--accent-amber)]'
                                : 'text-[var(--accent-emerald)]'
                            }`}
                          >
                            <span className="font-mono-tabular">#{idx + 1}</span>
                            {feat.direction === 'risk' ? (
                              <AlertTriangle className="w-3.5 h-3.5" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            )}
                            {feat.direction === 'risk' ? 'Risk factor' : 'Helpful asset'}
                          </span>
                          <span className="text-[var(--text-muted)] capitalize font-mono-tabular">
                            {feat.confidence} confidence
                          </span>
                        </div>
                        <h3 className="text-sm font-bold text-[var(--text-primary)] mt-1">
                          {feat.label}
                        </h3>
                        <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                          {feat.what_saw}
                        </p>
                      </li>
                    );
                  })}
                </ol>
              </section>
            </div>

            {/* RIGHT: Free / DIY / Upgrade Fixes mapped strictly from hacks.json */}
            <section className="md:col-span-7 frosted-panel rounded-2xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[var(--text-primary)]">
                    {dict.room.fixes}
                  </h2>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    Fixes &amp; impact ranges come strictly from the local hacks library, never from
                    the model
                  </p>
                </div>

                <div
                  className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] shrink-0"
                  role="tablist"
                  aria-label="Fix budget tabs"
                >
                  {(
                    [
                      { id: 'free', label: `Free (${result.fixes.free.length})` },
                      { id: 'diy', label: `DIY (${result.fixes.diy.length})` },
                      { id: 'upgrade', label: `Upgrade (${result.fixes.upgrade.length})` },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={activeTab === t.id}
                      onClick={() => setActiveTab(t.id)}
                      className={`min-h-[44px] px-3 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer ${
                        activeTab === t.id
                          ? 'bg-sky-700 text-white'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {activeFixes.length === 0 ? (
                <p className="text-sm text-[var(--text-muted)]">
                  No extra fixes needed in this tier for the detected features. Check the Free tab
                  first.
                </p>
              ) : (
                <div className="space-y-4">
                  {affordableTabFixes.map((hack) => (
                    <article key={hack.id} className="kpi-tile rounded-xl p-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-mono-tabular font-bold text-[var(--accent-emerald)]">
                          {hack.pm25_reduction_range}
                        </span>
                        <span className="font-semibold text-[var(--text-muted)]">
                          {hack.cost_tier === 'free'
                            ? dict.badges.free
                            : hack.cost_tier === 'low'
                              ? dict.badges.low
                              : dict.badges.medium}
                        </span>
                      </div>
                      <h3 className="text-sm sm:text-base font-bold text-[var(--text-primary)]">
                        {hack.title}
                      </h3>
                      <ul className="space-y-1 text-xs sm:text-sm text-[var(--text-secondary)] list-disc pl-5">
                        {hack.steps.map((s, idx) => (
                          <li key={idx}>{s}</li>
                        ))}
                      </ul>
                      <p className="text-xs text-[var(--text-muted)] pt-1">
                        Evidence note: {hack.evidence_note}
                      </p>
                    </article>
                  ))}

                  {/* Collapse unaffordable fixes in this tab under "Later, when you can" */}
                  {laterTabFixes.length > 0 && (
                    <details className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                      <summary className="min-h-[44px] flex items-center justify-between text-sm font-bold text-[var(--text-primary)] cursor-pointer list-none">
                        <span>
                          {dict.badges.laterWhenYouCan} ({laterTabFixes.length})
                        </span>
                        <ChevronDown className="w-4 h-4 text-[var(--text-muted)]" />
                      </summary>
                      <p className="text-xs text-[var(--text-muted)] mb-3">
                        {dict.plan.laterSubnote}
                      </p>
                      <div className="space-y-3">
                        {laterTabFixes.map((hack) => (
                          <article
                            key={hack.id}
                            className="p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] space-y-1.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-mono-tabular font-bold text-[var(--accent-emerald)]">
                                {hack.pm25_reduction_range}
                              </span>
                              <span className="text-[var(--text-muted)]">
                                {hack.cost_tier === 'low' ? dict.badges.low : dict.badges.medium}
                              </span>
                            </div>
                            <h3 className="text-sm font-bold text-[var(--text-primary)]">
                              {hack.title}
                            </h3>
                            <p className="text-xs text-[var(--text-secondary)]">
                              {hack.evidence_note}
                            </p>
                          </article>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
