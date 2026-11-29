/**
 * Real-server contract tests for every client schema passed to `fetchValidatedJson`
 * and `/api/plan` / `/api/air-quality` response handlers in `src/`.
 *
 * Ensures live Express JSON payloads (including extra/optional properties) always
 * validate cleanly through `src/lib/clientSchemas.ts` and `fetchValidatedJson`.
 */
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server.ts';
import { fetchValidatedJson } from '../src/lib/browserApis.ts';
import {
  AirQualityClientSchema,
  AiStatusClientSchema,
  CommunityDemoClientSchema,
  DailyPlanClientSchema,
  DemoFamilyClientSchema,
  GeocodeResponseClientSchema,
  HacksResponseClientSchema,
  HouseholdProfileClientSchema,
  OfflineGuidanceClientSchema,
  ReverseGeocodePartialClientSchema,
} from '../src/lib/clientSchemas.ts';

describe('Client validation schemas against real Express server responses', () => {
  let server: Server;
  let baseUrl = '';
  const prevDemoMode = process.env.DEMO_MODE;

  beforeAll(async () => {
    process.env.DEMO_MODE = 'true';
    const app = await createApp({ serveClient: false });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(
    () =>
      new Promise<void>((resolve) => {
        if (prevDemoMode === undefined) delete process.env.DEMO_MODE;
        else process.env.DEMO_MODE = prevDemoMode;
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  );

  it('validates GET /api/hacks through HacksResponseClientSchema & fetchValidatedJson', async () => {
    const raw = await (await fetch(`${baseUrl}/api/hacks`)).json();
    expect(HacksResponseClientSchema.safeParse(raw).success).toBe(true);
    const viaHelper = await fetchValidatedJson(`${baseUrl}/api/hacks`, HacksResponseClientSchema);
    expect(viaHelper).not.toBeNull();
    expect(viaHelper?.hacks.length).toBeGreaterThan(0);
  });

  it('validates GET /api/guidance through OfflineGuidanceClientSchema & fetchValidatedJson', async () => {
    const raw = await (await fetch(`${baseUrl}/api/guidance`)).json();
    expect(OfflineGuidanceClientSchema.safeParse(raw).success).toBe(true);
    const viaHelper = await fetchValidatedJson(
      `${baseUrl}/api/guidance`,
      OfflineGuidanceClientSchema,
    );
    expect(viaHelper).not.toBeNull();
    expect(viaHelper?.quickFiveMinuteActions.length).toBeGreaterThan(0);
  });

  it('validates GET /api/community through CommunityDemoClientSchema & fetchValidatedJson', async () => {
    const raw = await (await fetch(`${baseUrl}/api/community`)).json();
    expect(CommunityDemoClientSchema.safeParse(raw).success).toBe(true);
    const viaHelper = await fetchValidatedJson(
      `${baseUrl}/api/community`,
      CommunityDemoClientSchema,
    );
    expect(viaHelper).not.toBeNull();
    expect(viaHelper?.pledges.length).toBeGreaterThan(0);
  });

  it('validates GET /api/ai-status through AiStatusClientSchema & fetchValidatedJson', async () => {
    const raw = await (await fetch(`${baseUrl}/api/ai-status`)).json();
    expect(AiStatusClientSchema.safeParse(raw).success).toBe(true);
    const viaHelper = await fetchValidatedJson(`${baseUrl}/api/ai-status`, AiStatusClientSchema);
    expect(viaHelper).not.toBeNull();
    expect(typeof viaHelper?.enabled).toBe('boolean');
  });

  it('validates GET /api/demo-family through DemoFamilyClientSchema & HouseholdProfileClientSchema', async () => {
    const raw = await (await fetch(`${baseUrl}/api/demo-family`)).json();
    expect(DemoFamilyClientSchema.safeParse(raw).success).toBe(true);
    const viaHelper = await fetchValidatedJson(
      `${baseUrl}/api/demo-family`,
      DemoFamilyClientSchema,
    );
    expect(viaHelper).not.toBeNull();
    expect(HouseholdProfileClientSchema.safeParse(viaHelper?.profile).success).toBe(true);
  });

  it('validates GET /api/geocode (empty and city query) through GeocodeResponseClientSchema', async () => {
    for (const q of ['', 'Asansol']) {
      const url = `${baseUrl}/api/geocode?q=${encodeURIComponent(q)}`;
      const raw = await (await fetch(url)).json();
      expect(GeocodeResponseClientSchema.safeParse(raw).success).toBe(true);
      const viaHelper = await fetchValidatedJson(url, GeocodeResponseClientSchema);
      expect(viaHelper).not.toBeNull();
      expect(viaHelper?.results.length).toBeGreaterThan(0);
    }
  });

  it('validates GET /api/reverse-geocode through ReverseGeocodePartialClientSchema', async () => {
    const url = `${baseUrl}/api/reverse-geocode?lat=23.6889&lng=86.9661`;
    const raw = await (await fetch(url)).json();
    expect(ReverseGeocodePartialClientSchema.safeParse(raw).success).toBe(true);
    const viaHelper = await fetchValidatedJson(url, ReverseGeocodePartialClientSchema);
    expect(viaHelper).not.toBeNull();
    expect(typeof viaHelper?.city).toBe('string');
  }, 15_000);

  it('validates /api/air-quality and /api/plan responses through AirQualityClientSchema & DailyPlanClientSchema', async () => {
    const prevLlmProvider = process.env.LLM_PROVIDER;
    process.env.LLM_PROVIDER = 'none';
    try {
      const demoFamily = await fetchValidatedJson(
        `${baseUrl}/api/demo-family`,
        DemoFamilyClientSchema,
      );
      expect(demoFamily).not.toBeNull();

      const airRes = await fetch(`${baseUrl}/api/air-quality?lat=23.6889&lng=86.9661&demo=true`);
      expect(airRes.status).toBe(200);
      expect(AirQualityClientSchema.safeParse(await airRes.json()).success).toBe(true);

      const planRes = await fetch(`${baseUrl}/api/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profile: demoFamily?.profile,
          forceDemo: true,
          aqiStandard: 'india',
        }),
      });
      expect(planRes.status).toBe(200);
      const planJson = (await planRes.json()) as { plan: unknown; airQuality: unknown };
      expect(DailyPlanClientSchema.safeParse(planJson.plan).success).toBe(true);
      expect(AirQualityClientSchema.safeParse(planJson.airQuality).success).toBe(true);
    } finally {
      if (prevLlmProvider === undefined) delete process.env.LLM_PROVIDER;
      else process.env.LLM_PROVIDER = prevLlmProvider;
    }
  });

  it('tolerates extra unknown keys cleanly and rejects non-OK or malformed endpoints via fetchValidatedJson', async () => {
    expect(
      ReverseGeocodePartialClientSchema.safeParse({
        city: 'Asansol',
        admin1: 'West Bengal',
        unexpectedServerKey: true,
      }).success,
    ).toBe(true);
    const missing = await fetchValidatedJson(
      `${baseUrl}/api/does-not-exist`,
      OfflineGuidanceClientSchema,
    );
    expect(missing).toBeNull();
  });
});
