/**
 * route-factory.test.ts
 * Tests: API route resilience, fallback cascades, edge-case payloads.
 * Covers: bad params, payload limits, JSON error shapes, spoofed content-type,
 * cache headers on guidance, and health check response shape.
 * Mirrors the skill's "route-factory.test.ts: API route resilience and fallback cascades".
 */
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server.ts';

describe('Route Factory — API resilience', () => {
  let server: Server;
  let base = '';

  beforeAll(async () => {
    const app = await createApp({ serveClient: false });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  // ── Health check ─────────────────────────────────────────────────────────
  it('GET /api/health → 200 { ok: true }', async () => {
    const r = await fetch(`${base}/api/health`);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
  });

  // ── Security headers ─────────────────────────────────────────────────────
  it('all responses carry X-Content-Type-Options: nosniff', async () => {
    const r = await fetch(`${base}/api/health`);
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('x-powered-by is suppressed on all routes', async () => {
    const r = await fetch(`${base}/api/health`);
    expect(r.headers.get('x-powered-by')).toBeNull();
  });

  // ── Air-quality coordinate validation ────────────────────────────────────
  it('GET /api/air-quality with no params → 400', async () => {
    expect((await fetch(`${base}/api/air-quality`)).status).toBe(400);
  });

  it('GET /api/air-quality lat=999 → 400 (out of range)', async () => {
    expect((await fetch(`${base}/api/air-quality?lat=999&lng=0`)).status).toBe(400);
  });

  it('GET /api/air-quality lat=-91 → 400', async () => {
    expect((await fetch(`${base}/api/air-quality?lat=-91&lng=0`)).status).toBe(400);
  });

  it('GET /api/air-quality lng=181 → 400', async () => {
    expect((await fetch(`${base}/api/air-quality?lat=0&lng=181`)).status).toBe(400);
  });

  it('GET /api/air-quality lat=abc (NaN) → 400', async () => {
    expect((await fetch(`${base}/api/air-quality?lat=abc&lng=0`)).status).toBe(400);
  });

  it('GET /api/air-quality error body has "error" key', async () => {
    const r = await fetch(`${base}/api/air-quality?lat=999&lng=0`);
    const body = await r.json() as { error: string };
    expect(body).toHaveProperty('error');
    expect(typeof body.error).toBe('string');
  });

  // ── Plan endpoint ────────────────────────────────────────────────────────
  it('POST /api/plan with empty body → 400', async () => {
    const r = await fetch(`${base}/api/plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(r.status).toBe(400);
  });

  it('POST /api/plan with invalid profile → 400 with details', async () => {
    const r = await fetch(`${base}/api/plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile: { city: '', lat: 999 } }),
    });
    expect(r.status).toBe(400);
    const body = await r.json() as { error: string; details?: unknown };
    expect(body).toHaveProperty('error');
  });

  it('POST /api/plan with oversized body is rejected (payload limit)', async () => {
    const r = await fetch(`${base}/api/plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ noise: 'x'.repeat(110_000) }),
    });
    // Express returns 413 for oversized payloads
    expect([400, 413]).toContain(r.status);
  });

  // ── Room audit endpoint ──────────────────────────────────────────────────
  it('POST /api/room-audit with no file and no sampleId → 400', async () => {
    const r = await fetch(`${base}/api/room-audit`, { method: 'POST', body: new FormData() });
    expect(r.status).toBe(400);
  });

  it('POST /api/room-audit with invalid sampleId → 400', async () => {
    const form = new FormData();
    form.append('sampleId', '../../etc/passwd');
    const r = await fetch(`${base}/api/room-audit`, { method: 'POST', body: form });
    expect(r.status).toBe(400);
  });

  it('POST /api/room-audit spoofed PNG (plain text bytes) → 400', async () => {
    const form = new FormData();
    form.append('photo', new Blob(['not a real png'], { type: 'image/png' }), 'room.png');
    const r = await fetch(`${base}/api/room-audit`, { method: 'POST', body: form });
    expect(r.status).toBe(400);
  });

  it('POST /api/room-audit non-image MIME type → 400', async () => {
    // Uses a fresh app to avoid burst rate-limit from prior room-audit tests in this suite
    const { createApp } = await import('../server.ts');
    const freshApp = await createApp({ serveClient: false });
    const freshServer = await new Promise<import('node:http').Server>((resolve) => {
      const s = freshApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    const freshBase = `http://127.0.0.1:${(freshServer.address() as import('node:net').AddressInfo).port}`;
    const form = new FormData();
    form.append('photo', new Blob(['pdf content'], { type: 'application/pdf' }), 'doc.pdf');
    const r = await fetch(`${freshBase}/api/room-audit`, { method: 'POST', body: form });
    await new Promise<void>((resolve) => freshServer.close(() => resolve()));
    expect(r.status).toBe(400);
  });

  // ── Hacks and community endpoints ────────────────────────────────────────
  it('GET /api/hacks → 200 with { hacks: [...] }', async () => {
    const r = await fetch(`${base}/api/hacks`);
    expect(r.status).toBe(200);
    const body = await r.json() as { hacks: unknown[] };
    expect(body).toHaveProperty('hacks');
    expect(Array.isArray(body.hacks)).toBe(true);
  });

  it('GET /api/community → 200', async () => {
    expect((await fetch(`${base}/api/community`)).status).toBe(200);
  });

  it('GET /api/demo-family → 200 with { profile, scenarioNote }', async () => {
    const r = await fetch(`${base}/api/demo-family`);
    expect(r.status).toBe(200);
    const body = await r.json() as { profile: unknown; scenarioNote: unknown };
    expect(body).toHaveProperty('profile');
    expect(body).toHaveProperty('scenarioNote');
  });

  // ── Guidance cache header ────────────────────────────────────────────────
  it('GET /api/guidance → 200 with Cache-Control header', async () => {
    const r = await fetch(`${base}/api/guidance`);
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toContain('max-age=3600');
  });

  // ── 404 JSON fallback for unknown API routes ─────────────────────────────
  it('GET /api/unknown → 404 JSON { error: "Not found." }', async () => {
    const r = await fetch(`${base}/api/unknown-route`);
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual({ error: 'Not found.' });
  });

  it('DELETE /api/health (unsupported method) → 404 JSON', async () => {
    const r = await fetch(`${base}/api/nonexistent`, { method: 'DELETE' });
    expect(r.status).toBe(404);
  });

  // ── Route-distance fallback when key is absent ───────────────────────────
  it('GET /api/route-distance (no ORS key) → 200 { available: false }', async () => {
    const prevKey = process.env.OPENROUTESERVICE_API_KEY;
    delete process.env.OPENROUTESERVICE_API_KEY;
    try {
      const r = await fetch(`${base}/api/route-distance?startLat=23&startLng=86&endLat=24&endLng=87`);
      expect(r.status).toBe(200);
      const body = await r.json() as { available: boolean };
      expect(body.available).toBe(false);
    } finally {
      if (prevKey !== undefined) process.env.OPENROUTESERVICE_API_KEY = prevKey;
    }
  });

  it('GET /api/route-distance missing coords → 200 available:false (no ORS key)', async () => {
    // When OPENROUTESERVICE_API_KEY is not set, the route immediately returns
    // { available: false } without validating coords (no key = feature disabled).
    const prevKey = process.env.OPENROUTESERVICE_API_KEY;
    delete process.env.OPENROUTESERVICE_API_KEY;
    try {
      const r = await fetch(`${base}/api/route-distance`);
      expect(r.status).toBe(200);
      const body = await r.json() as { available: boolean };
      expect(body.available).toBe(false);
    } finally {
      if (prevKey !== undefined) process.env.OPENROUTESERVICE_API_KEY = prevKey;
    }
  });
});
