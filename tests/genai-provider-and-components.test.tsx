// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { AirQualitySnapshot, DailyPlanResponse, HouseholdProfile } from '../lib/types.ts';
import { AiStatusChip } from '../src/components/AiStatusChip.tsx';
import { DailyPlanView } from '../src/components/DailyPlanView.tsx';
import { LiveMapView } from '../src/components/LiveMapView.tsx';
import { VoiceChatView } from '../src/components/VoiceChatView.tsx';
import { getDict } from '../src/i18n/index.ts';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const PROFILE: HouseholdProfile = {
  city: 'Asansol',
  pincode: '713301',
  lat: 23.6889,
  lng: 86.9661,
  members: [
    { id: 'm1', label: 'Aarav', ageGroup: 'child', conditions: ['asthma'] },
    { id: 'm2', label: 'Parent', ageGroup: 'adult', conditions: ['none'] },
  ],
  homeType: 'apartment',
  windows: 'leaky',
  cookingFuel: 'lpg',
  commuteMode: 'two_wheeler',
  schoolRunHour: 8,
  outdoorWork: false,
  budgetTier: '500',
  language: 'en',
  hasPurifier: false,
  usesIncenseOrCoil: true,
};

const DEMO_AQ: AirQualitySnapshot = {
  pm25: 274.5,
  aqi: 325,
  level: 'hazardous',
  source: 'measured',
  sourceLabel: 'Demo Asansol',
  station: null,
  nearbyStations: [],
  timestamp: '2026-11-28T07:00:00.000Z',
  freshnessMinutes: 15,
  demoMode: true,
  demoReason: 'Unit test fixture',
  currentWeather: {
    tempC: 15,
    humidity: 70,
    windKmh: 2.8,
    windDirDeg: 280,
    precipMm: 0,
    inversionRisk: 'high',
    inversionProxyUsed: 'boundary_layer_height',
  },
  hourly: Array.from({ length: 24 }, (_, hour) => ({
    time: `2026-11-28T${String(hour).padStart(2, '0')}:00`,
    hour,
    pm25: hour >= 13 && hour <= 15 ? 95 : 220,
    aqi: hour >= 13 && hour <= 15 ? 171 : 270,
    tempC: 16,
    humidity: 60,
    windKmh: 6,
    windDirDeg: 270,
    precipMm: 0,
    boundaryLayerM: 320,
    inversionRisk: hour >= 13 && hour <= 15 ? 'low' : 'high',
  })),
  bestWindow: { startHour: 13, endHour: 16, avgPm25: 95 },
  worstWindow: { startHour: 6, endHour: 9, avgPm25: 275 },
};

const RULE_PLAN: DailyPlanResponse = {
  status: { level: 'hazardous', one_line: 'Severe air right now.', right_now: 'Stay indoors.' },
  actions: [
    {
      id: 'act-seal',
      hackId: 'close_windows_peak',
      time: 'Now',
      title: 'Keep windows shut',
      why: 'Slows outdoor smoke.',
      cost_tier: 'free',
      impact_range: '15–30%',
      confidence: 'high',
      category: 'ventilation',
      isGeneralGuidance: false,
    },
  ],
  why_it_matters: 'Exposure drops with sealing.',
  receipt: {
    baselineDailyDoseUgm3h: 4000,
    baselineAvg24hPm25: 166,
    plannedDailyDoseUgm3h: { low: 2500, mid: 2900, high: 3300 },
    plannedAvg24hPm25: { low: 104, mid: 120, high: 137 },
    avoidedDoseUgm3h: { low: 700, mid: 1100, high: 1500 },
    percentReduction: { low: 18, mid: 28, high: 38 },
    whoGuideline24hUgm3: 15,
    whoMultipleBaseline: 11.1,
    whoMultiplePlanned: { low: 6.9, mid: 8.0, high: 9.1 },
    hoursAnalyzed: 24,
    appliedInterventionIds: ['sealing'],
    assumptionIds: ['infiltration'],
    explanation: 'Model range estimate.',
  },
  receipt_summary: 'Model range estimate for exposure avoided.',
  tomorrow_tip: 'Stage masks by door.',
  disclaimers: ['Not medical advice.'],
  meta: {
    provider: 'rule-based',
    toolsCalled: ['get_air_quality'],
    demoMode: true,
    groundingVerified: true,
    generatedAt: '2026-11-28T07:00:00.000Z',
    language: 'en',
  },
};

describe('GenAI UI indicators & Ask Assistant component tests', () => {
  const dict = getDict('en');

  it('AiStatusChip renders "AI on" vs "AI off (rule-based mode)" with explanatory tooltip', () => {
    const { rerender } = render(
      <AiStatusChip
        status={{
          enabled: false,
          provider: 'none',
          features: { planExplainer: false, roomVision: false, assistant: false },
        }}
        dict={dict}
      />,
    );
    const chipOff = screen.getByTestId('ai-status-chip');
    expect(chipOff).toHaveTextContent('AI off (rule-based mode)');
    expect(chipOff.getAttribute('title')).toMatch(/rule/i);

    rerender(
      <AiStatusChip
        status={{
          enabled: true,
          provider: 'anthropic',
          features: { planExplainer: true, roomVision: true, assistant: true },
        }}
        dict={dict}
      />,
    );
    const chipOn = screen.getByTestId('ai-status-chip');
    expect(chipOn).toHaveTextContent('AI on');
    expect(chipOn.getAttribute('title')).toMatch(/grounded/i);
  });

  it('DailyPlanView shows "Rule-based" vs "Explained by AI" badge', () => {
    const { rerender } = render(
      <DailyPlanView
        profile={PROFILE}
        airQuality={DEMO_AQ}
        plan={RULE_PLAN}
        loading={false}
        error={null}
        completedIds={[]}
        onToggleAction={vi.fn()}
        onRefresh={vi.fn()}
        onOpenAssumptions={vi.fn()}
        dict={dict}
      />,
    );
    expect(screen.getByTestId('plan-explainer-badge')).toHaveTextContent('Rule-based');

    rerender(
      <DailyPlanView
        profile={PROFILE}
        airQuality={DEMO_AQ}
        plan={{ ...RULE_PLAN, meta: { ...RULE_PLAN.meta, provider: 'anthropic' } }}
        loading={false}
        error={null}
        completedIds={[]}
        onToggleAction={vi.fn()}
        onRefresh={vi.fn()}
        onOpenAssumptions={vi.fn()}
        dict={dict}
      />,
    );
    expect(screen.getByTestId('plan-explainer-badge')).toHaveTextContent('Explained by AI');
  });

  it('VoiceChatView hides mic button when SpeechRecognition is absent and toggles "Why I recommend this"', async () => {
    // Ensure SpeechRecognition is unsupported (like Firefox / jsdom default)
    const w = window as unknown as Record<string, unknown>;
    delete w.SpeechRecognition;
    delete w.webkitSpeechRecognition;

    Element.prototype.scrollTo = vi.fn();

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          answer: 'Cleanest window is 1 PM – 4 PM.',
          why: [{ kind: 'data', ref: 'PM2.5 274.5 µg/m³' }],
          sources: [
            {
              id: 'who-pm25-guideline',
              name: 'WHO Global Air Quality Guidelines (2021)',
              url: 'https://www.who.int/publications/i/item/9789240034228',
              verified: true,
            },
          ],
          mode: 'retrieval',
          isLive: false,
          updatedAt: '2026-11-28T07:00:00.000Z',
          disclaimer: 'Not medical advice.',
        }),
        { status: 200 },
      ),
    );

    render(
      <VoiceChatView
        profile={PROFILE}
        airQuality={DEMO_AQ}
        plan={RULE_PLAN}
        dict={dict}
        isOnline={true}
      />,
    );

    expect(screen.queryByTestId('assistant-mic-btn')).not.toBeInTheDocument();
    expect(screen.getByTestId('mic-unsupported-note')).toHaveTextContent(/not supported/i);
    expect(screen.getByRole('log')).toHaveAttribute('aria-live', 'polite');

    // Click first suggestion chip to trigger assistant answer
    const chip = screen.getByRole('button', { name: /cleanest outdoor window/i });
    fireEvent.click(chip);

    await waitFor(() => {
      expect(screen.getByText('Cleanest window is 1 PM – 4 PM.')).toBeInTheDocument();
    });

    expect(screen.getByTestId('assistant-live-demo-badge')).toHaveTextContent('DEMO');

    // Toggle "Why I recommend this"
    const whyToggle = screen.getByTestId('why-toggle');
    expect(whyToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('why-panel')).not.toBeInTheDocument();

    fireEvent.click(whyToggle);
    expect(whyToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('why-panel')).toHaveTextContent('PM2.5 274.5 µg/m³');
    expect(screen.getByTestId('why-panel')).toHaveTextContent(
      'WHO Global Air Quality Guidelines (2021)',
    );

    fireEvent.click(whyToggle);
    expect(whyToggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('LiveMapView initializes Leaflet cleanly across loading true->false, reload false->true->false, and dataSaver toggles', () => {
    const { rerender, container } = render(
      <LiveMapView
        profile={PROFILE}
        airQuality={DEMO_AQ}
        loading={true}
        dataSaver={false}
        dict={dict}
      />,
    );
    expect(screen.queryByTestId('live-map-canvas')).not.toBeInTheDocument();

    rerender(
      <LiveMapView
        profile={PROFILE}
        airQuality={DEMO_AQ}
        loading={false}
        dataSaver={false}
        dict={dict}
      />,
    );
    expect(screen.getByTestId('live-map-canvas')).toBeInTheDocument();
    expect(container.querySelector('.leaflet-container')).toBeTruthy();

    // Simulate clicking Refresh / switching AQI while on the Live Map tab (loading flips false->true->false)
    rerender(
      <LiveMapView
        profile={PROFILE}
        airQuality={DEMO_AQ}
        loading={true}
        dataSaver={false}
        dict={dict}
      />,
    );
    expect(screen.queryByTestId('live-map-canvas')).not.toBeInTheDocument();

    rerender(
      <LiveMapView
        profile={PROFILE}
        airQuality={DEMO_AQ}
        loading={false}
        dataSaver={false}
        dict={dict}
      />,
    );
    expect(screen.getByTestId('live-map-canvas')).toBeInTheDocument();
    expect(container.querySelector('.leaflet-container')).toBeTruthy();

    rerender(
      <LiveMapView
        profile={PROFILE}
        airQuality={DEMO_AQ}
        loading={false}
        dataSaver={true}
        dict={dict}
      />,
    );
    expect(screen.getByTestId('live-map-data-saver')).toBeInTheDocument();

    rerender(
      <LiveMapView
        profile={PROFILE}
        airQuality={DEMO_AQ}
        loading={false}
        dataSaver={false}
        dict={dict}
      />,
    );
    expect(screen.getByTestId('live-map-canvas')).toBeInTheDocument();
    expect(container.querySelector('.leaflet-container')).toBeTruthy();
  });
});
