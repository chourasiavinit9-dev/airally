/**
 * Feature unit and UI tests for Clean-Air Route Planner, No-Cost Action Mode,
 * School Mode privacy defaults, Offline Cache + OfflineBanner, Voice Guide fallback,
 * and Community Action Board suppression threshold (< 5 households).
 */
// @vitest-environment jsdom
import { describe, expect, it, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { AirQualitySnapshot, ForecastHour, HackEntry, PlanAction } from '../lib/types.ts';
import { createTestForecastHourly, createTestProfile } from './helpers/fixtures.ts';
import {
  computeWhatIfDelta,
  evaluateTripOption,
  evaluateTripScenarios,
  HAZARDOUS_PM25_THRESHOLD,
} from '../src/lib/scenarios.ts';
import {
  buildFiveMinuteQuickList,
  filterZeroCostActions,
  filterZeroCostHacks,
} from '../src/lib/noCostMode.ts';
import { buildSchoolDailyBrief } from '../src/lib/schoolMode.ts';
import {
  buildCacheLocationKey,
  formatOfflineBannerText,
  OFFLINE_CACHE_KEY,
  readOfflineCache,
  writeOfflineCache,
} from '../src/lib/offlineCache.ts';
import { detectVoiceAvailability } from '../src/lib/voiceGuide.ts';
import {
  filterPrivacySafeBuckets,
  MIN_PRIVACY_HOUSEHOLDS,
  type NeighbourhoodGoalBucket,
} from '../src/lib/communityBoard.ts';
import { getDict } from '../src/i18n/index.ts';
import { HacksLibraryView } from '../src/components/HacksLibraryView.tsx';
import { SchoolModeModal } from '../src/components/SchoolModeModal.tsx';
import { OfflineBanner } from '../src/components/OfflineBanner.tsx';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const SAMPLE_HOURLY = createTestForecastHourly(
  (hour) => (hour === 8 ? 260 : hour === 14 ? 85 : hour === 15 ? 95 : 140),
  {
    datePrefix: '2026-11-27',
    extendHour: (hour) => ({
      time: `2026-11-27T${String(hour).padStart(2, '0')}:00:00Z`,
      aqi: hour === 8 ? 310 : hour === 14 ? 166 : 195,
      tempC: hour === 8 ? 11 : 21,
      humidity: hour === 8 ? 74 : 48,
      windKmh: hour === 8 ? 3 : 11,
      boundaryLayerM: hour === 8 ? 190 : 880,
      inversionRisk: hour === 8 ? 'high' : hour === 14 ? 'low' : 'moderate',
    }),
  },
);

const SAMPLE_PROFILE = createTestProfile({
  lat: 23.6739,
  lng: 86.9524,
  budgetTier: '5000',
  usesIncenseOrCoil: false,
  members: [
    { id: 'm1', label: 'Aarav', ageGroup: 'child', conditions: ['asthma'] },
    { id: 'm2', label: 'Meera', ageGroup: 'adult', conditions: ['none'] },
  ],
});

const SAMPLE_AIR: AirQualitySnapshot = {
  pm25: 260,
  aqi: 310,
  level: 'hazardous',
  source: 'modelled',
  sourceLabel: 'Demo',
  station: null,
  nearbyStations: [],
  timestamp: '2026-11-27T08:00:00.000Z',
  freshnessMinutes: 0,
  demoMode: true,
  demoReason: 'Seeded test fixture',
  currentWeather: {
    tempC: 11,
    humidity: 74,
    windKmh: 3,
    windDirDeg: 290,
    precipMm: 0,
    inversionRisk: 'high',
    inversionProxyUsed: 'boundary_layer_height',
  },
  hourly: SAMPLE_HOURLY,
  bestWindow: { startHour: 13, endHour: 15, avgPm25: 88 },
  worstWindow: { startHour: 7, endHour: 9, avgPm25: 260 },
};

describe('Feature 8: Clean-Air Route Planner & What-If Simulator (scenarios.ts)', () => {
  it('changes top ranking when user weights shift between exposure, emissions, and cost', () => {
    const modes = ['walk', 'car', 'metro', 'bus'] as const;

    const emissionsFirst = evaluateTripScenarios({
      distanceKm: 6,
      departureHour: 14,
      availableModes: [...modes],
      hourly: SAMPLE_HOURLY,
      hasSensitiveMember: false,
      candidateDepartureHours: [14],
      weights: { exposure: 0, emissions: 100, time: 0, cost: 0 },
    });

    const exposureFirst = evaluateTripScenarios({
      distanceKm: 6,
      departureHour: 14,
      availableModes: [...modes],
      hourly: SAMPLE_HOURLY,
      hasSensitiveMember: false,
      candidateDepartureHours: [14],
      weights: { exposure: 100, emissions: 0, time: 0, cost: 0 },
    });

    expect(emissionsFirst.recommendedOption?.mode).toBe('walk');
    expect(exposureFirst.recommendedOption?.mode).toBe('metro');
    expect(emissionsFirst.recommendedOption?.mode).not.toBe(exposureFirst.recommendedOption?.mode);
  });

  it('guarantees monotonicity: same trip at a cleaner hour never raises estimated exposure', () => {
    const pollutedTrip = evaluateTripOption({
      mode: 'two_wheeler',
      distanceKm: 8,
      departureHour: 8, // 260 ug/m3
      hourly: SAMPLE_HOURLY,
    });
    const cleanerTrip = evaluateTripOption({
      mode: 'two_wheeler',
      distanceKm: 8,
      departureHour: 14, // 85 ug/m3
      hourly: SAMPLE_HOURLY,
    });

    expect(cleanerTrip.exposureUgm3h.low).toBeLessThanOrEqual(pollutedTrip.exposureUgm3h.low);
    expect(cleanerTrip.exposureUgm3h.mid).toBeLessThanOrEqual(pollutedTrip.exposureUgm3h.mid);
    expect(cleanerTrip.exposureUgm3h.high).toBeLessThanOrEqual(pollutedTrip.exposureUgm3h.high);

    const delta = computeWhatIfDelta(pollutedTrip, cleanerTrip);
    expect(delta.exposureDeltaMidUgm3h).toBeLessThan(0);
  });

  it('handles zero distance and missing forecast hours safely without NaN', () => {
    const zeroTrip = evaluateTripOption({
      mode: 'car',
      distanceKm: 0,
      departureHour: 8,
      hourly: SAMPLE_HOURLY,
    });
    expect(zeroTrip.exposureUgm3h).toEqual({ low: 0, mid: 0, high: 0 });
    expect(zeroTrip.co2Grams).toEqual({ low: 0, mid: 0, high: 0 });
    expect(zeroTrip.doorToDoorMinutes).toEqual({ low: 0, mid: 0, high: 0 });
    expect(zeroTrip.costInr).toEqual({ low: 0, mid: 0, high: 0 });

    const sparseHourly: ForecastHour[] = [SAMPLE_HOURLY[14]];
    const missingHourTrip = evaluateTripOption({
      mode: 'bus',
      distanceKm: 5,
      departureHour: 8, // missing from sparseHourly
      hourly: sparseHourly,
    });
    expect(missingHourTrip.missingHourFallbackUsed).toBe(true);
    expect(missingHourTrip.ambientPm25).toBe(85);
    expect(Number.isFinite(missingHourTrip.exposureUgm3h.mid)).toBe(true);
  });

  it('activates safety override for sensitive members during hazardous hours', () => {
    const result = evaluateTripScenarios({
      distanceKm: 5,
      departureHour: 8, // 260 >= 225 hazardous threshold
      availableModes: ['walk', 'metro', 'car'],
      hourly: SAMPLE_HOURLY,
      hasSensitiveMember: true,
    });
    expect(result.safetyOverride.departurePm25).toBeGreaterThanOrEqual(HAZARDOUS_PM25_THRESHOLD);
    expect(result.safetyOverride.active).toBe(true);
    expect(result.safetyOverride.recommendations.some((r) => /postpone/i.test(r))).toBe(true);
  });
});

describe('Feature 9: No-Cost Action Mode (zero paid items ever shown)', () => {
  const mixedActions: PlanAction[] = [
    {
      id: 'a-free',
      hackId: 'h-free',
      time: '07:00',
      title: 'Close windows & seal door gap with damp towel',
      why: 'Reduces peak infiltration at ₹0.',
      cost_tier: 'free',
      impact_range: '15–30% lower infiltration',
      confidence: 'medium',
      category: 'ventilation',
      isGeneralGuidance: false,
    },
    {
      id: 'a-low',
      hackId: 'h-paid',
      time: '08:00',
      title: 'Wear fitted N95 mask on school run',
      why: 'Cuts outdoor particulate dose.',
      cost_tier: 'low',
      impact_range: '65–88% lower outdoor intake',
      confidence: 'high',
      category: 'mask',
      isGeneralGuidance: false,
    },
    {
      id: 'a-med',
      hackId: null,
      time: '21:00',
      title: 'Run bedroom HEPA air purifier',
      why: 'Lowers overnight PM2.5.',
      cost_tier: 'medium',
      impact_range: '48–72% lower bedroom PM2.5',
      confidence: 'high',
      category: 'general',
      isGeneralGuidance: false,
    },
  ];

  const mixedHacks: HackEntry[] = [
    {
      id: 'h-free',
      title: 'Wet-cloth door draft seal',
      cost_tier: 'free',
      room_fix_tab: 'free',
      pm25_reduction_range: '15–30%',
      steps: ['Fold damp towel', 'Press along door base'],
      evidence_note: 'Illustrative draft reduction.',
      applicable_to: {
        home_types: ['apartment', 'house', 'kutcha'],
        fuels: ['lpg', 'induction', 'biomass', 'kerosene'],
        min_budget: '0',
      },
      tags: ['ventilation'],
    },
    {
      id: 'h-paid',
      title: 'DIY Corsi-Rosenthal MERV-13 Fan Box',
      cost_tier: 'low',
      room_fix_tab: 'diy',
      pm25_reduction_range: '40–65%',
      steps: ['Tape MERV-13 filter to box fan'],
      evidence_note: 'Illustrative filtration.',
      applicable_to: {
        home_types: ['apartment', 'house'],
        fuels: ['lpg', 'induction'],
        min_budget: '500',
      },
      tags: ['filtration'],
    },
  ];

  it('filters out all paid plan actions and hacks in pure helpers', () => {
    const freeActions = filterZeroCostActions(mixedActions);
    expect(freeActions.every((a) => a.cost_tier === 'free')).toBe(true);
    expect(freeActions.map((a) => a.id)).toEqual(['a-free']);

    const freeHacks = filterZeroCostHacks(mixedHacks);
    expect(freeHacks.every((h) => h.cost_tier === 'free')).toBe(true);
    expect(freeHacks.map((h) => h.id)).toEqual(['h-free']);

    const quickList = buildFiveMinuteQuickList(mixedActions);
    expect(quickList.every((item) => item.cost_tier === 'free')).toBe(true);
  });

  it('never renders any paid item in HacksLibraryView when noCostOnly is enabled', () => {
    render(
      <HacksLibraryView
        hacks={mixedHacks}
        profile={SAMPLE_PROFILE}
        noCostOnly={true}
        dict={getDict('en')}
      />,
    );
    expect(screen.getByText('Wet-cloth door draft seal')).toBeTruthy();
    expect(screen.queryByText('DIY Corsi-Rosenthal MERV-13 Fan Box')).toBeNull();
  });
});

describe('Feature 10: School Mode (health notes excluded by default)', () => {
  it('excludes health notes by default in buildSchoolDailyBrief and includes them only on opt-in', () => {
    const dict = getDict('en');
    const defaultBrief = buildSchoolDailyBrief({
      profile: SAMPLE_PROFILE,
      airQuality: SAMPLE_AIR,
      dict,
    });
    expect(defaultBrief.healthNoteLine).toBeNull();
    expect(defaultBrief.plainText.toLowerCase()).not.toContain('asthma');

    const optedInBrief = buildSchoolDailyBrief({
      profile: SAMPLE_PROFILE,
      airQuality: SAMPLE_AIR,
      dict,
      options: { includeHealthNotes: true },
    });
    expect(optedInBrief.healthNoteLine).toContain('ASTHMA');
    expect(optedInBrief.plainText).toContain('ASTHMA');
  });

  it('hides health note row in SchoolModeModal until user explicitly checks opt-in checkbox', () => {
    render(
      <SchoolModeModal
        open={true}
        onClose={() => {}}
        profile={SAMPLE_PROFILE}
        airQuality={SAMPLE_AIR}
        dict={getDict('en')}
      />,
    );
    expect(screen.queryByTestId('school-health-note-row')).toBeNull();
    expect(screen.queryByText(/ASTHMA/i)).toBeNull();

    const toggle = screen.getByTestId('school-health-toggle') as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);

    expect(screen.getByTestId('school-health-note-row')).toBeTruthy();
    expect(screen.getByText(/ASTHMA/i)).toBeTruthy();
  });
});

describe('Feature 11: Offline Mode cache read/write & OfflineBanner', () => {
  it('writes and reads cached snapshot and renders offline timestamp banner', () => {
    const savedAtIso = '2026-11-27T08:15:00.000Z';
    const written = writeOfflineCache({
      airQuality: SAMPLE_AIR,
      savedAtIso,
    });
    expect(written).not.toBeNull();
    expect(localStorage.getItem(OFFLINE_CACHE_KEY)).toBeTruthy();

    const restored = readOfflineCache();
    expect(restored?.airQuality?.pm25).toBe(260);
    expect(restored?.savedAtIso).toBe(savedAtIso);
    expect(buildCacheLocationKey(23.2361, 87.0703, false)).not.toBe(
      buildCacheLocationKey(28.6139, 77.209, false),
    );
    expect(buildCacheLocationKey(23.2361, 87.0703, true)).not.toBe(
      buildCacheLocationKey(23.2361, 87.0703, false),
    );

    const expectedText = formatOfflineBannerText(savedAtIso);
    expect(expectedText).toMatch(/^Offline: showing data from /);

    render(<OfflineBanner isOnline={false} cachedSavedAtIso={savedAtIso} />);
    expect(screen.getByTestId('offline-banner').textContent).toContain(
      'Offline: showing data from',
    );
  });

  it('renders nothing in OfflineBanner when online', () => {
    const { container } = render(
      <OfflineBanner isOnline={true} cachedSavedAtIso="2026-11-27T08:15:00.000Z" />,
    );
    expect(container.firstChild).toBeNull();
  });
});

describe('Feature 12: Voice Guide availability & unsupported-language fallback', () => {
  it('returns clear text fallback when requested language voice is missing or speech API is absent', () => {
    const onlyEnglishVoices = [{ lang: 'en-US', name: 'English US' }];
    const bnResult = detectVoiceAvailability('bn', onlyEnglishVoices, true);
    expect(bnResult.supported).toBe(false);
    expect(bnResult.fallbackMessage).toContain('Bengali');
    expect(bnResult.fallbackMessage).toContain('text plan');

    const noApiResult = detectVoiceAvailability('en', onlyEnglishVoices, false);
    expect(noApiResult.supported).toBe(false);
    expect(noApiResult.fallbackMessage).toContain('not supported');

    const enResult = detectVoiceAvailability('en', onlyEnglishVoices, true);
    expect(enResult.supported).toBe(true);
    expect(enResult.fallbackMessage).toBeNull();
  });
});

describe('Feature 13: Community Action Board privacy suppression (< 5 households)', () => {
  it('suppresses aggregate figures when contributing households < 5 and reveals when >= 5', () => {
    const buckets: NeighbourhoodGoalBucket[] = [
      {
        id: 'small-block',
        bucketLabel: 'PIN 713301 · East Block',
        goalTitle: 'No incense nights',
        contributingHouseholds: 3,
        targetHouseholds: 20,
        aggregateActionsCompleted: 12,
      },
      {
        id: 'threshold-block',
        bucketLabel: 'PIN 713301 · South Block',
        goalTitle: 'No idling at school gate',
        contributingHouseholds: 4,
        targetHouseholds: 20,
        aggregateActionsCompleted: 16,
      },
      {
        id: 'large-block',
        bucketLabel: 'PIN 713301 · North Block',
        goalTitle: 'Zero open waste burning',
        contributingHouseholds: 12,
        targetHouseholds: 30,
        aggregateActionsCompleted: 90,
      },
    ];

    const filtered = filterPrivacySafeBuckets(buckets, null, MIN_PRIVACY_HOUSEHOLDS);
    expect(filtered[0].isSuppressed).toBe(true);
    expect(filtered[0].displayProgressPct).toBeNull();
    expect(filtered[0].displayCountText).toContain('Hidden until at least 5 households');

    expect(filtered[1].isSuppressed).toBe(true);
    expect(filtered[2].isSuppressed).toBe(false);
    expect(filtered[2].displayCountText).toContain('12 / 30 households');

    // Opting into the 4-household bucket crosses threshold -> 5 households -> revealed
    const afterOptIn = filterPrivacySafeBuckets(buckets, 'threshold-block', MIN_PRIVACY_HOUSEHOLDS);
    expect(afterOptIn[1].isSuppressed).toBe(false);
    expect(afterOptIn[1].displayCountText).toContain('5 / 20 households');
  });
});
