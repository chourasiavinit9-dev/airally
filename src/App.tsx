import React, { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import {
  AlertTriangle,
  Camera,
  ClipboardCheck,
  Contrast,
  Crosshair,
  Database,
  GraduationCap,
  LayoutGrid,
  Lightbulb,
  Map as MapIcon,
  MessageSquare,
  Moon,
  Radio,
  Route,
  Sun,
  Users,
  WifiOff,
  Zap,
} from 'lucide-react';
import { roundCoordinate } from '../lib/constants.ts';
import { safeJsonParse } from '../lib/json.ts';
import {
  AirQualitySnapshotSchema,
  AqiStandardSchema,
  DailyPlanResponseSchema,
  HouseholdProfileSchema,
  ThemeModeSchema,
  type AirQualitySnapshot,
  type AqiStandard,
  type DailyPlanResponse,
  type HackEntry,
  type HouseholdProfile,
  type Language,
  type ThemeMode,
} from '../lib/types.ts';
import { AiStatusChip, type AiStatusChipData } from './components/AiStatusChip.tsx';
import type { CommunityDemoData } from './components/CommunityLedgerView.tsx';
import { OnboardingModal } from './components/OnboardingModal.tsx';
import { OfflineBanner } from './components/OfflineBanner.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { TelemetryBentoGrid } from './components/widgets/TelemetryBentoGrid.tsx';

// Code-split secondary views & modals so First Load JS stays lean and Leaflet/Room assets defer until opened.
const DailyPlanView = lazy(() =>
  import('./components/DailyPlanView.tsx').then((m) => ({ default: m.DailyPlanView })),
);
const VoiceChatView = lazy(() =>
  import('./components/VoiceChatView.tsx').then((m) => ({ default: m.VoiceChatView })),
);
const RoutePlannerView = lazy(() =>
  import('./components/RoutePlannerView.tsx').then((m) => ({ default: m.RoutePlannerView })),
);
const LiveMapView = lazy(() =>
  import('./components/LiveMapView.tsx').then((m) => ({ default: m.LiveMapView })),
);
const RoomAuditorView = lazy(() =>
  import('./components/RoomAuditorView.tsx').then((m) => ({ default: m.RoomAuditorView })),
);
const HacksLibraryView = lazy(() =>
  import('./components/HacksLibraryView.tsx').then((m) => ({ default: m.HacksLibraryView })),
);
const CommunityLedgerView = lazy(() =>
  import('./components/CommunityLedgerView.tsx').then((m) => ({ default: m.CommunityLedgerView })),
);
const SchoolModeModal = lazy(() =>
  import('./components/SchoolModeModal.tsx').then((m) => ({ default: m.SchoolModeModal })),
);
const AssumptionsDrawer = lazy(() =>
  import('./components/AssumptionsDrawer.tsx').then((m) => ({ default: m.AssumptionsDrawer })),
);
import { getDict } from './i18n/index.ts';
import {
  formatIsoDate,
  readHabitLogFromStorage,
  upsertTodayHabitEntry,
  writeHabitLogToStorage,
  type HabitAxis,
  type HabitLog,
} from './lib/habits.ts';
import {
  buildCacheLocationKey,
  DATA_SAVER_KEY,
  readOfflineCache,
  useOnlineStatus,
  writeOfflineCache,
  type OfflineGuidance,
} from './lib/offlineCache.ts';

type TabId = 'widgets' | 'plan' | 'ask' | 'routes' | 'map' | 'room' | 'hacks' | 'community';

const QuickHabitsStorageSchema = z.object({
  date: z.string(),
  axes: z
    .object({
      commute: z.number(),
      cooking: z.number(),
      ventilation: z.number(),
      mask: z.number(),
      community: z.number(),
    })
    .partial(),
});

const STORAGE_PROFILE_KEY = 'airally_profile_v1';
const STORAGE_LIVE_PROFILE_KEY = 'airally_live_profile_v1';
const STORAGE_COMPLETED_KEY = 'airally_completed_actions_v1';
const STORAGE_PLEDGES_KEY = 'airally_joined_pledges_v1';
const STORAGE_THEME_KEY = 'airally_theme_v1';
const STORAGE_NOCOST_KEY = 'airally_nocost_mode_v1';
const STORAGE_AQI_STANDARD_KEY = 'airally_aqi_standard_v1';

function readStorage<T>(key: string, schema: z.ZodType<T>, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return safeJsonParse(raw, schema) ?? fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [profile, setProfile] = useState<HouseholdProfile | null>(() =>
    readStorage(STORAGE_PROFILE_KEY, HouseholdProfileSchema.nullable(), null),
  );
  const [activeTab, setActiveTab] = useState<TabId>('widgets');
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [assumptionsOpen, setAssumptionsOpen] = useState(false);
  const [schoolModeOpen, setSchoolModeOpen] = useState(false);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() =>
    readStorage(STORAGE_THEME_KEY, ThemeModeSchema, 'light'),
  );
  const [noCostOnly, setNoCostOnly] = useState<boolean>(() =>
    readStorage(STORAGE_NOCOST_KEY, z.boolean(), false),
  );
  const [dataSaver, setDataSaver] = useState<boolean>(() =>
    readStorage(DATA_SAVER_KEY, z.boolean(), false),
  );
  const [aqiStandard, setAqiStandard] = useState<AqiStandard>(() =>
    readStorage(STORAGE_AQI_STANDARD_KEY, AqiStandardSchema, 'india'),
  );
  const [forceDemo, setForceDemo] = useState(false);

  const isOnline = useOnlineStatus();
  const initialCache = readOfflineCache();
  const initialCacheMatchesProfile = Boolean(
    profile && initialCache?.locationKey === buildCacheLocationKey(profile.lat, profile.lng, false),
  );
  const [cachedSavedAtIso, setCachedSavedAtIso] = useState<string | null>(() =>
    initialCacheMatchesProfile ? (initialCache?.savedAtIso ?? null) : null,
  );

  const [airQuality, setAirQuality] = useState<AirQualitySnapshot | null>(() =>
    initialCacheMatchesProfile ? (initialCache?.airQuality ?? null) : null,
  );
  const [plan, setPlan] = useState<DailyPlanResponse | null>(() =>
    initialCacheMatchesProfile ? (initialCache?.plan ?? null) : null,
  );
  const [hacks, setHacks] = useState<HackEntry[]>(() => initialCache?.hacks ?? []);
  const [community, setCommunity] = useState<CommunityDemoData | null>(null);
  const [aiStatus, setAiStatus] = useState<AiStatusChipData | null>(null);

  const [loadingPlan, setLoadingPlan] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [locatingGps, setLocatingGps] = useState(false);

  const [completedIds, setCompletedIds] = useState<string[]>(() =>
    readStorage(STORAGE_COMPLETED_KEY, z.array(z.string()), []),
  );
  const [joinedPledgeIds, setJoinedPledgeIds] = useState<string[]>(() =>
    readStorage(STORAGE_PLEDGES_KEY, z.array(z.string()), ['pledge-no-burning']),
  );
  const [habitLog, setHabitLog] = useState<HabitLog>(() => readHabitLogFromStorage());
  const [quickHabitAxes, setQuickHabitAxes] = useState<Partial<Record<HabitAxis, number>>>(() => {
    const todayKey = formatIsoDate(new Date());
    const stored = readStorage(
      'airally_quick_habits_v1',
      QuickHabitsStorageSchema.nullable(),
      null,
    );
    return stored && stored.date === todayKey ? stored.axes : {};
  });

  // Persist No-Cost, Data-Saver & AQI-Standard toggles
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_NOCOST_KEY, JSON.stringify(noCostOnly));
      localStorage.setItem(DATA_SAVER_KEY, JSON.stringify(dataSaver));
      localStorage.setItem(STORAGE_AQI_STANDARD_KEY, JSON.stringify(aqiStandard));
    } catch {
      // ignore storage quota
    }
  }, [noCostOnly, dataSaver, aqiStandard]);

  // Keep today's habit entry synchronized with completed plan actions, quick-logged habits, and active pledges
  useEffect(() => {
    const hasQuickAxes = Object.values(quickHabitAxes).some((v) => (v ?? 0) > 0);
    if (!plan && completedIds.length === 0 && joinedPledgeIds.length === 0 && !hasQuickAxes) return;
    const completedCategories = (plan?.actions ?? [])
      .filter((a) => completedIds.includes(a.id))
      .map((a) => a.category);

    setHabitLog((prev) => {
      const next = upsertTodayHabitEntry(prev, {
        completedCategories,
        joinedPledgesCount: joinedPledgeIds.length,
        extraAxes: quickHabitAxes,
      });
      writeHabitLogToStorage(next);
      return next;
    });
  }, [completedIds, joinedPledgeIds, quickHabitAxes, plan]);

  // Sync light / high-contrast / dark classes on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark', 'high-contrast');
    if (themeMode === 'dark') root.classList.add('dark');
    if (themeMode === 'high-contrast') root.classList.add('high-contrast');
    try {
      localStorage.setItem(STORAGE_THEME_KEY, JSON.stringify(themeMode));
    } catch {
      // ignore storage quota
    }
  }, [themeMode]);

  useEffect(() => {
    fetch('/api/hacks')
      .then((r) => r.json())
      .then((d: { hacks?: HackEntry[] }) => {
        if (Array.isArray(d.hacks)) {
          setHacks(d.hacks);
          writeOfflineCache({ hacks: d.hacks });
        }
      })
      .catch(() => {});

    fetch('/api/guidance')
      .then((r) => r.json())
      .then((g: OfflineGuidance) => {
        if (g && g.version) {
          writeOfflineCache({ guidance: g });
        }
      })
      .catch(() => {});

    fetch('/api/community')
      .then((r) => r.json())
      .then((d: CommunityDemoData) => setCommunity(d))
      .catch(() => {});

    fetch('/api/ai-status')
      .then((r) => (r.ok ? r.json() : null))
      .then((s: AiStatusChipData | null) => {
        if (s && typeof s.enabled === 'boolean') setAiStatus(s);
      })
      .catch(() => {});
  }, []);

  const fetchPlanAndAir = useCallback(
    async (
      targetProfile: HouseholdProfile,
      demoFlag: boolean,
      scale: AqiStandard,
      voiceNote?: string,
    ) => {
      const targetLocationKey = buildCacheLocationKey(
        targetProfile.lat,
        targetProfile.lng,
        demoFlag,
      );

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const cached = readOfflineCache();
        if (cached?.airQuality && cached?.plan) {
          setAirQuality(cached.airQuality);
          setPlan(cached.plan);
          setCachedSavedAtIso(cached.savedAtIso);
          setPlanError(null);
        }
        return;
      }

      setLoadingPlan(true);
      setPlanError(null);
      try {
        const resp = await fetch('/api/plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profile: targetProfile,
            forceDemo: demoFlag,
            aqiStandard: scale,
            voiceNote,
          }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data.error || 'Could not build daily plan.');
        }
        const planParsed = DailyPlanResponseSchema.safeParse(data.plan);
        const airParsed = AirQualitySnapshotSchema.safeParse(data.airQuality);
        if (!planParsed.success || !airParsed.success) {
          throw new Error('Unexpected response shape from server.');
        }
        const nextPlan = planParsed.data;
        const nextAir = airParsed.data;
        setPlan(nextPlan);
        setAirQuality(nextAir);
        const saved = writeOfflineCache({
          airQuality: nextAir,
          plan: nextPlan,
          locationKey: targetLocationKey,
        });
        if (saved) setCachedSavedAtIso(saved.savedAtIso);
      } catch (err) {
        const cached = readOfflineCache();
        if (cached?.airQuality && cached?.plan && cached.locationKey === targetLocationKey) {
          setAirQuality(cached.airQuality);
          setPlan(cached.plan);
          setCachedSavedAtIso(cached.savedAtIso);
        } else {
          setPlanError(err instanceof Error ? err.message : 'Network error loading plan.');
        }
      } finally {
        setLoadingPlan(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (profile) {
      fetchPlanAndAir(profile, forceDemo, aqiStandard);
    }
  }, [profile, forceDemo, aqiStandard, fetchPlanAndAir]);

  const applySavedLiveProfile = (next: HouseholdProfile) => {
    setProfile(next);
    localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(next));
    localStorage.setItem(STORAGE_LIVE_PROFILE_KEY, JSON.stringify(next));
  };

  const handleDetectMyLocation = useCallback(
    (silent = false) => {
      if (!profile || typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        if (!silent) setProfileModalOpen(true);
        return;
      }
      setLocatingGps(true);
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const lat = roundCoordinate(pos.coords.latitude);
          const lng = roundCoordinate(pos.coords.longitude);
          let city = `My Location (${lat.toFixed(2)}, ${lng.toFixed(2)})`;
          let pincode = profile.pincode === '713301' ? '' : profile.pincode;
          try {
            const resp = await fetch(`/api/reverse-geocode?lat=${lat}&lng=${lng}`);
            if (resp.ok) {
              const rev = (await resp.json()) as { city?: string; pincode?: string };
              if (rev.city) city = rev.city;
              if (rev.pincode) pincode = rev.pincode;
            }
          } catch {
            // keep coordinate label fallback
          }
          const updated: HouseholdProfile = { ...profile, city, pincode, lat, lng };
          setForceDemo(false);
          applySavedLiveProfile(updated);
          setLocatingGps(false);
        },
        () => {
          setLocatingGps(false);
          if (!silent) setProfileModalOpen(true);
        },
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 300_000 },
      );
    },
    [profile],
  );

  // If user still has old Asansol seed (no real live profile saved), auto-detect GPS once per session.
  useEffect(() => {
    if (!profile || typeof navigator === 'undefined' || !('geolocation' in navigator)) return;
    const savedLive = readStorage(
      STORAGE_LIVE_PROFILE_KEY,
      HouseholdProfileSchema.nullable(),
      null,
    );
    if (savedLive) return;
    const tryOnce = () => {
      try {
        if (sessionStorage.getItem('airally_auto_gps_tried')) return;
        sessionStorage.setItem('airally_auto_gps_tried', '1');
      } catch {
        // ignore storage restrictions
      }
      handleDetectMyLocation(true);
    };
    if ('permissions' in navigator && typeof navigator.permissions.query === 'function') {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((perm) => {
          if (perm.state === 'granted' || perm.state === 'prompt') {
            tryOnce();
          }
        })
        .catch(tryOnce);
    } else {
      tryOnce();
    }
  }, [profile, handleDetectMyLocation]);

  const exitDemoToUserLocation = () => {
    setForceDemo(false);
    const savedLive = readStorage(
      STORAGE_LIVE_PROFILE_KEY,
      HouseholdProfileSchema.nullable(),
      null,
    );
    if (savedLive) {
      setProfile(savedLive);
      localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(savedLive));
      return;
    }
    if (profile?.city.toLowerCase().includes('asansol')) {
      handleDetectMyLocation(false);
    }
  };

  const handleSaveProfile = (next: HouseholdProfile, enableDemo = false) => {
    setProfile(next);
    localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(next));
    if (!enableDemo) {
      localStorage.setItem(STORAGE_LIVE_PROFILE_KEY, JSON.stringify(next));
    }
    setProfileModalOpen(false);
    setForceDemo(enableDemo);
  };

  const handleLanguageChange = (lang: Language) => {
    if (!profile) return;
    const updated = { ...profile, language: lang };
    setProfile(updated);
    localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(updated));
    // A11y: update <html lang> so screen readers announce in the correct language
    document.documentElement.lang = lang === 'hi' ? 'hi' : lang === 'bn' ? 'bn' : 'en';
  };

  const handleToggleAction = (actionId: string) => {
    setCompletedIds((prev) => {
      const next = prev.includes(actionId)
        ? prev.filter((id) => id !== actionId)
        : [...prev, actionId];
      localStorage.setItem(STORAGE_COMPLETED_KEY, JSON.stringify(next));
      return next;
    });
  };

  const handleTogglePledge = (pledgeId: string) => {
    setJoinedPledgeIds((prev) => {
      const next = prev.includes(pledgeId)
        ? prev.filter((id) => id !== pledgeId)
        : [...prev, pledgeId];
      localStorage.setItem(STORAGE_PLEDGES_KEY, JSON.stringify(next));
      return next;
    });
  };

  const handleQuickLogHabit = useCallback((axis: HabitAxis) => {
    setQuickHabitAxes((prev) => {
      const next = {
        ...prev,
        [axis]: Math.min(5, (prev[axis] ?? 0) + 1),
      };
      try {
        localStorage.setItem(
          'airally_quick_habits_v1',
          JSON.stringify({ date: formatIsoDate(new Date()), axes: next }),
        );
      } catch {
        // ignore storage quota
      }
      return next;
    });
  }, []);

  const cycleTheme = () => {
    setThemeMode((prev) =>
      prev === 'light' ? 'high-contrast' : prev === 'high-contrast' ? 'dark' : 'light',
    );
  };

  const lang = profile?.language ?? 'en';
  const dict = getDict(lang);

  // Sync <html lang> whenever profile language changes (including on initial load)
  // This ensures screen readers announce content in the correct language.
  useEffect(() => {
    document.documentElement.lang = lang === 'hi' ? 'hi' : lang === 'bn' ? 'bn' : 'en';
  }, [lang]);

  if (!profile) {
    return (
      <OnboardingModal
        initialProfile={null}
        dict={dict}
        isModal={false}
        onSave={handleSaveProfile}
      />
    );
  }

  const isDemoActive = Boolean(airQuality?.demoMode || plan?.meta.demoMode || forceDemo);
  const formattedTimestamp = airQuality
    ? new Date(airQuality.timestamp).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '--:--';

  const navItems: Array<{
    id: TabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'widgets', label: 'Widgets', icon: LayoutGrid },
    { id: 'plan', label: dict.nav.plan, icon: ClipboardCheck },
    { id: 'ask', label: dict.nav.ask, icon: MessageSquare },
    { id: 'routes', label: 'Routes', icon: Route },
    { id: 'map', label: dict.nav.map, icon: MapIcon },
    { id: 'room', label: dict.nav.room, icon: Camera },
    { id: 'hacks', label: dict.nav.hacks, icon: Lightbulb },
    { id: 'community', label: dict.nav.community, icon: Users },
  ];

  return (
    <div className="min-h-screen text-[var(--text-primary)] flex flex-col pb-20 md:pb-0">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2 focus:rounded-lg focus:bg-sky-700 focus:text-white focus:text-xs focus:font-bold"
      >
        Skip to main content
      </a>
      {/* STRICT 3-ZONE TOP BAR CONTRACT (Brand — Nav Links — 1 Primary Action) */}
      <header className="sticky top-0 z-30 h-14 bg-[var(--bg-surface)]/95 backdrop-blur-md border-b border-[var(--border-hairline)] print:hidden">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setActiveTab('widgets')}
            className="min-h-[44px] text-lg font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer flex items-center"
          >
            AirAlly
          </button>

          <nav
            className="hidden md:flex flex-1 min-w-0 overflow-x-auto items-center text-sm font-medium"
            aria-label="Primary navigation"
          >
            <div className="flex items-center gap-3.5 lg:gap-5 mx-auto">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`min-h-[44px] px-1 whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                    activeTab === item.id
                      ? 'border-[var(--accent-sky)] text-[var(--text-primary)] font-bold'
                      : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </nav>

          <button
            type="button"
            onClick={() => setProfileModalOpen(true)}
            className="min-h-[44px] px-4 rounded-xl bg-sky-700 hover:bg-sky-600 text-white font-semibold text-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            {dict.nav.profile}
          </button>
        </div>
      </header>

      {/* OFFLINE CACHE BANNER (Feature 11) */}
      <OfflineBanner isOnline={isOnline} cachedSavedAtIso={cachedSavedAtIso} />

      {/* LOCATION & ACCESSIBILITY WORKSPACE TOOLBAR */}
      <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] print:hidden">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-[var(--text-secondary)]">
            <span className="font-bold text-[var(--text-primary)]">
              {isDemoActive &&
              airQuality?.demoMode &&
              !profile.city.toLowerCase().includes('asansol')
                ? `Asansol Demo (${profile.city} paused)`
                : profile.city}
            </span>
            <button
              type="button"
              data-testid="quick-gps-btn"
              onClick={() => handleDetectMyLocation(false)}
              disabled={locatingGps}
              className="min-h-[34px] px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-sky-500 text-[11px] font-semibold text-sky-700 dark:text-sky-300 inline-flex items-center gap-1 cursor-pointer"
              title="Detect GPS coordinates and load AQI for your exact location"
            >
              <Crosshair
                className={`w-3 h-3 ${locatingGps ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{locatingGps ? 'Locating…' : 'My Location'}</span>
            </button>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-mono-tabular font-bold text-[11px] ${
                isDemoActive
                  ? 'bg-amber-500/15 border-amber-700/50 text-amber-900 dark:text-amber-300'
                  : 'bg-emerald-500/15 border-emerald-700/50 text-emerald-900 dark:text-emerald-300'
              }`}
            >
              {isDemoActive ? (
                <AlertTriangle className="w-3 h-3" aria-hidden="true" />
              ) : (
                <Radio className="w-3 h-3" aria-hidden="true" />
              )}
              {isDemoActive ? dict.badges.demo : dict.badges.live} · {formattedTimestamp}
            </span>
            <AiStatusChip status={aiStatus} dict={dict} />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* No-Cost Action Mode Toggle (Feature 9) */}
            <button
              type="button"
              data-testid="no-cost-mode-toggle"
              onClick={() => setNoCostOnly((prev) => !prev)}
              aria-pressed={noCostOnly}
              className={`min-h-[44px] px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                noCostOnly
                  ? 'border-emerald-700 bg-emerald-700 text-white'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
              }`}
              title="Show zero-spend (₹0) actions, hacks, and routes only"
            >
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{noCostOnly ? '₹0 Only ON' : '₹0 Mode'}</span>
            </button>

            {/* School Mode Trigger (Feature 10) */}
            <button
              type="button"
              data-testid="open-school-mode-btn"
              onClick={() => setSchoolModeOpen(true)}
              className="min-h-[44px] px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-xs font-semibold flex items-center gap-1 whitespace-nowrap hover:border-[var(--accent-sky)] cursor-pointer"
            >
              <GraduationCap className="w-3.5 h-3.5 text-[var(--accent-sky)]" aria-hidden="true" />
              <span>{dict.school.openBtn}</span>
            </button>

            {/* Data-Saver Toggle (Feature 11) */}
            <button
              type="button"
              data-testid="data-saver-toggle"
              onClick={() => setDataSaver((prev) => !prev)}
              aria-pressed={dataSaver}
              className={`min-h-[44px] px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                dataSaver
                  ? 'border-sky-700 bg-sky-700 text-white'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
              }`}
              title="Skip map tiles and large charts to save mobile data"
            >
              <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{dataSaver ? 'Lite ON' : 'Data Saver'}</span>
            </button>

            {/* In-App PWA Install Prompt (Feature 11) */}
            <PWAInstallButton />

            {/* Demo Toggle */}
            <button
              type="button"
              onClick={() => (forceDemo ? exitDemoToUserLocation() : setForceDemo(true))}
              className={`min-h-[44px] px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                forceDemo
                  ? 'border-amber-700/60 text-amber-900 dark:text-amber-300 bg-amber-500/12'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
              }`}
              aria-pressed={forceDemo}
              title="Toggle seeded severe-smog demo dataset"
            >
              <Database className="w-3.5 h-3.5" />
              {forceDemo ? 'Demo ON' : 'Demo'}
            </button>

            {/* India NAQI (CPCB) vs US AQI (EPA) Scale Switcher */}
            <div
              className="flex items-center p-0.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)]"
              role="group"
              aria-label="AQI scale"
              title="Switch between India CPCB NAQI and US EPA AQI scales"
            >
              {(
                [
                  { id: 'india', label: 'IN AQI' },
                  { id: 'us', label: 'US AQI' },
                ] as Array<{ id: AqiStandard; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`aqi-scale-${opt.id}`}
                  onClick={() => setAqiStandard(opt.id)}
                  aria-pressed={aqiStandard === opt.id}
                  className={`min-h-[40px] px-2 rounded-md text-xs font-bold cursor-pointer ${
                    aqiStandard === opt.id
                      ? 'bg-sky-700 text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* EN / HI / BN Static Language Switcher */}
            <div
              className="flex items-center p-0.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)]"
              role="group"
              aria-label="Language"
            >
              {(
                [
                  { code: 'en', label: 'EN' },
                  { code: 'hi', label: 'हिं' },
                  { code: 'bn', label: 'বাং' },
                ] as Array<{ code: Language; label: string }>
              ).map((l) => (
                <button
                  key={l.code}
                  type="button"
                  onClick={() => handleLanguageChange(l.code)}
                  className={`min-h-[40px] min-w-[38px] px-2 rounded-md text-xs font-bold cursor-pointer ${
                    lang === l.code
                      ? 'bg-sky-700 text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>

            {/* Light / High-Contrast Light / Dark Toggle */}
            <button
              type="button"
              onClick={cycleTheme}
              className="min-h-[44px] px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              aria-label="Toggle Light, Light High-Contrast, or Dark theme"
              title="Cycle theme: Light → Light High-Contrast → Dark"
            >
              {themeMode === 'high-contrast' ? (
                <Contrast className="w-4 h-4" />
              ) : themeMode === 'dark' ? (
                <Moon className="w-4 h-4 text-sky-400" />
              ) : (
                <Sun className="w-4 h-4 text-amber-600" />
              )}
              <span>
                {themeMode === 'high-contrast'
                  ? dict.theme.highContrast
                  : themeMode === 'dark'
                    ? dict.theme.dark
                    : dict.theme.daylight}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* CLEAR DEMO SIMULATION NOTICE WHEN DEMO IS ACTIVE */}
      {isDemoActive && (
        <div
          role="status"
          className="border-b border-amber-600/40 bg-amber-500/12 text-amber-950 dark:text-amber-200 print:hidden"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-2 font-medium">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                <strong>Demo Simulation Active:</strong> Showing scripted severe-smog sample data
                (274.5 µg/m³ PM2.5 in Asansol), not live readings for {profile.city}.
              </span>
            </span>
            {forceDemo && (
              <button
                type="button"
                onClick={exitDemoToUserLocation}
                className="min-h-[34px] px-3 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs cursor-pointer"
              >
                Switch to Live AQI
              </button>
            )}
          </div>
        </div>
      )}

      {/* MAIN CONTENT VIEWPORT */}
      <main
        id="main-content"
        className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-5 print:hidden"
      >
        {activeTab === 'widgets' && (
          <TelemetryBentoGrid
            profile={profile}
            airQuality={airQuality}
            plan={plan}
            loading={loadingPlan}
            error={planError}
            completedIds={completedIds}
            habitLog={habitLog}
            appThemeMode={themeMode}
            noCostOnly={noCostOnly}
            dataSaver={dataSaver}
            isOnline={isOnline}
            aqiStandard={aqiStandard}
            onToggleAction={handleToggleAction}
            onQuickLogHabit={handleQuickLogHabit}
            onRefresh={() => fetchPlanAndAir(profile, forceDemo, aqiStandard)}
            onOpenAssumptions={() => setAssumptionsOpen(true)}
          />
        )}

        <Suspense
          fallback={
            <div className="space-y-4" aria-busy="true">
              <div className="h-44 rounded-2xl frosted-panel animate-pulse" />
              <div className="h-64 rounded-2xl frosted-panel animate-pulse" />
            </div>
          }
        >
          {activeTab === 'plan' && (
            <DailyPlanView
              profile={profile}
              airQuality={airQuality}
              plan={plan}
              loading={loadingPlan}
              error={planError}
              completedIds={completedIds}
              onToggleAction={handleToggleAction}
              onRefresh={(voiceNote) => fetchPlanAndAir(profile, forceDemo, aqiStandard, voiceNote)}
              onOpenAssumptions={() => setAssumptionsOpen(true)}
              onOpenSchoolMode={() => setSchoolModeOpen(true)}
              noCostOnly={noCostOnly}
              dataSaver={dataSaver}
              isOnline={isOnline}
              aqiStandard={aqiStandard}
              dict={dict}
            />
          )}

          {activeTab === 'ask' && (
            <VoiceChatView
              profile={profile}
              airQuality={airQuality}
              plan={plan}
              dict={dict}
              isOnline={isOnline}
            />
          )}

          {activeTab === 'routes' && (
            <RoutePlannerView
              profile={profile}
              airQuality={airQuality}
              noCostOnly={noCostOnly}
              onOpenAssumptions={() => setAssumptionsOpen(true)}
            />
          )}

          {activeTab === 'map' && (
            <LiveMapView
              profile={profile}
              airQuality={airQuality}
              loading={loadingPlan}
              dataSaver={dataSaver}
              aqiStandard={aqiStandard}
              dict={dict}
            />
          )}

          {activeTab === 'room' && <RoomAuditorView profile={profile} dict={dict} />}

          {activeTab === 'hacks' && (
            <HacksLibraryView hacks={hacks} profile={profile} noCostOnly={noCostOnly} dict={dict} />
          )}

          {activeTab === 'community' && (
            <CommunityLedgerView
              profile={profile}
              plan={plan}
              completedActionIds={completedIds}
              community={community}
              joinedPledgeIds={joinedPledgeIds}
              onTogglePledge={handleTogglePledge}
              onOpenAssumptions={() => setAssumptionsOpen(true)}
              dataSaver={dataSaver}
              dict={dict}
            />
          )}
        </Suspense>
      </main>

      {/* MANDATORY ATTRIBUTION & MEDICAL DISCLAIMER FOOTER */}
      <footer className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] mt-8 print:hidden">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
          <div className="font-medium">{dict.footer.notMedical}</div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="https://open-meteo.com/"
              target="_blank"
              rel="noreferrer"
              className="text-[var(--accent-sky)] font-semibold hover:underline"
            >
              {dict.footer.weatherAttr}
            </a>
            <span aria-hidden="true">·</span>
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noreferrer"
              className="hover:underline"
            >
              {dict.footer.osmAttr}
            </a>
            <span aria-hidden="true">·</span>
            <a
              href="https://openaq.org/"
              target="_blank"
              rel="noreferrer"
              className="hover:underline"
            >
              {dict.footer.openaqAttr}
            </a>
          </div>
        </div>
      </footer>

      {/* MOBILE THUMB-ZONE BOTTOM NAVIGATION (44px+ hitboxes, <= 15% sticky height) */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-[var(--bg-surface)]/95 backdrop-blur-md border-t border-[var(--border-hairline)] grid grid-cols-8 items-center print:hidden"
        aria-label="Mobile navigation"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                active ? 'text-[var(--accent-sky)] font-bold' : 'text-[var(--text-muted)]'
              }`}
              aria-current={active ? 'page' : undefined}
            >
              <Icon className="w-4 h-4" />
              <span className="text-[9px] font-semibold leading-none truncate max-w-full px-0.5">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>

      {profileModalOpen && (
        <OnboardingModal
          initialProfile={profile}
          dict={dict}
          isModal={true}
          onSave={handleSaveProfile}
          onClose={() => setProfileModalOpen(false)}
        />
      )}

      <Suspense fallback={null}>
        {schoolModeOpen && (
          <SchoolModeModal
            open={schoolModeOpen}
            onClose={() => setSchoolModeOpen(false)}
            profile={profile}
            airQuality={airQuality}
            dict={dict}
          />
        )}

        {assumptionsOpen && (
          <AssumptionsDrawer open={assumptionsOpen} onClose={() => setAssumptionsOpen(false)} />
        )}
      </Suspense>
    </div>
  );
}
