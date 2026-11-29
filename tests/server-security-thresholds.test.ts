/**
 * Confirms Split 1 preserved exact rate-limit thresholds on real `createApp()` instances
 * and byte-identical production Content-Security-Policy + security headers vs commit `e18f73e`.
 */
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createTestProfile } from './helpers/fixtures.ts';
import { startTestServer } from './helpers/testServer.ts';

const BASELINE_E18F73E_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.org https://*.basemaps.cartocdn.com",
  "connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function forceOfflineDeterministicEnv() {
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.ANTHROPIC_MODEL;
  delete process.env.GEMINI_MODEL;
  process.env.LLM_PROVIDER = 'none';
  process.env.DEMO_MODE = 'true';
}

describe('Split 1 verification: production CSP parity & live createApp() rate limits', () => {
  const savedEnv = { ...process.env };

  afterEach(() => {
    vi.useRealTimers();
    process.env = { ...savedEnv };
  });

  afterAll(() => {
    vi.resetModules();
    process.env = { ...savedEnv };
  });

  it('emits a byte-identical production Content-Security-Policy and identical security headers vs e18f73e', async () => {
    vi.resetModules();
    process.env.NODE_ENV = 'production';
    const { createApp } = await import('../server.ts');
    const app = await createApp({ serveClient: false });
    const server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    try {
      const res = await fetch(`${baseUrl}/api/health`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-security-policy')).toBe(BASELINE_E18F73E_CSP);
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
      expect(res.headers.get('permissions-policy')).toBe(
        'geolocation=(self), microphone=(self), camera=()',
      );
      expect(res.headers.get('x-powered-by')).toBeNull();
    } finally {
      await new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      });
    }
  });

  it('triggers /api/plan burst (6th in 3s) and sliding-window (11th in 1m) 429 limits on real createApp() without blocking /api/guidance', async () => {
    forceOfflineDeterministicEnv();
    const profile = createTestProfile();
    const postPlan = (baseUrl: string) =>
      fetch(`${baseUrl}/api/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile, forceDemo: true }),
      });

    // 1. Burst threshold: 5 allowed within 3s, 6th returns 429 + Retry-After
    const burstHandle = await startTestServer({ serveClient: false });
    forceOfflineDeterministicEnv();
    try {
      for (let i = 0; i < 5; i++) {
        const okRes = await postPlan(burstHandle.baseUrl);
        expect(okRes.status).toBe(200);
      }
      const burstBlocked = await postPlan(burstHandle.baseUrl);
      expect(burstBlocked.status).toBe(429);
      expect(Number(burstBlocked.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);
      expect(await burstBlocked.json()).toEqual({
        error: 'Too many requests. Please wait a moment.',
      });

      // Other routes stay unaffected by /api/plan limiter
      expect((await fetch(`${burstHandle.baseUrl}/api/guidance`)).status).toBe(200);
      expect((await fetch(`${burstHandle.baseUrl}/api/hacks`)).status).toBe(200);
    } finally {
      await burstHandle.close();
    }

    // 2. Sliding-window threshold: space bursts >3s apart, 11th request in 1 minute returns 429
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-28T07:00:00.000Z'));
    const slideHandle = await startTestServer({ serveClient: false });
    forceOfflineDeterministicEnv();
    try {
      for (let i = 0; i < 5; i++) {
        expect((await postPlan(slideHandle.baseUrl)).status).toBe(200);
      }
      vi.advanceTimersByTime(3_100);
      for (let i = 0; i < 5; i++) {
        expect((await postPlan(slideHandle.baseUrl)).status).toBe(200);
      }
      vi.advanceTimersByTime(3_100);

      const eleventh = await postPlan(slideHandle.baseUrl);
      expect(eleventh.status).toBe(429);
      expect(eleventh.headers.get('retry-after')).toBe('60');
      expect(await eleventh.json()).toEqual({ error: 'Rate limit exceeded. Please slow down.' });

      // Unaffected endpoints keep returning 200
      expect((await fetch(`${slideHandle.baseUrl}/api/guidance`)).status).toBe(200);
      expect((await fetch(`${slideHandle.baseUrl}/api/health`)).status).toBe(200);
    } finally {
      await slideHandle.close();
    }
  });
});
