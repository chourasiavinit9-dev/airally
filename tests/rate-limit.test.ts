/**
 * rate-limit.test.ts
 * Tests: Fixed-window and dual burst+sliding-window rate limiters.
 * Covers: IP isolation, 429 response with Retry-After, window reset,
 * and the dual limiter blocking on burst before sliding.
 * Mirrors the skill's "rate-limit.test.ts: Sliding-window IP rate limiting" requirement.
 */
import type { Request, Response } from 'express';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { createRateLimiter, createDualRateLimiter } from '../server/security.ts';

// ── Test helpers ──────────────────────────────────────────────────────────────

function makeReq(ip: string): Request {
  return { ip } as Request;
}

function makeRes() {
  const ctx = { status: 200, body: undefined as unknown, headers: {} as Record<string, string> };
  const res = {
    setHeader(k: string, v: string) {
      ctx.headers[k] = v;
      return this;
    },
    status(code: number) {
      ctx.status = code;
      return this;
    },
    json(b: unknown) {
      ctx.body = b;
      return this;
    },
  } as unknown as Response;
  return { res, ctx };
}

function call(limiter: ReturnType<typeof createRateLimiter>, ip: string) {
  const { res, ctx } = makeRes();
  let passed = false;
  limiter(makeReq(ip), res, () => {
    passed = true;
  });
  return { passed, status: ctx.status, body: ctx.body, headers: ctx.headers };
}

// ── Fixed-window rate limiter ─────────────────────────────────────────────────
describe('createRateLimiter (fixed window)', () => {
  it('allows requests up to the limit', () => {
    const limiter = createRateLimiter(3, 60_000);
    expect(call(limiter, '1.2.3.4').passed).toBe(true);
    expect(call(limiter, '1.2.3.4').passed).toBe(true);
    expect(call(limiter, '1.2.3.4').passed).toBe(true);
  });

  it('blocks the request over the limit with 429', () => {
    const limiter = createRateLimiter(2, 60_000);
    call(limiter, '1.2.3.5');
    call(limiter, '1.2.3.5');
    const blocked = call(limiter, '1.2.3.5');
    expect(blocked.passed).toBe(false);
    expect(blocked.status).toBe(429);
  });

  it('sets Retry-After header when blocked', () => {
    const limiter = createRateLimiter(1, 60_000);
    call(limiter, '1.2.3.6');
    const blocked = call(limiter, '1.2.3.6');
    expect(blocked.headers['Retry-After']).toBeDefined();
    expect(Number(blocked.headers['Retry-After'])).toBeGreaterThan(0);
  });

  it('different IPs have independent buckets', () => {
    const limiter = createRateLimiter(1, 60_000);
    call(limiter, '10.0.0.1');
    call(limiter, '10.0.0.1'); // exhausted
    const other = call(limiter, '10.0.0.2');
    expect(other.passed).toBe(true); // separate IP, fresh bucket
  });

  it('allows again after window resets (fake timers)', () => {
    vi.useFakeTimers();
    const limiter = createRateLimiter(1, 1_000);
    call(limiter, '192.0.2.1');
    expect(call(limiter, '192.0.2.1').passed).toBe(false); // blocked
    vi.advanceTimersByTime(1_001);
    expect(call(limiter, '192.0.2.1').passed).toBe(true); // window reset
    vi.useRealTimers();
  });
});

// ── Dual burst+sliding-window rate limiter ────────────────────────────────────
describe('createDualRateLimiter (burst=5/3s + sliding=20/10m)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('allows requests within burst limit', () => {
    const limiter = createDualRateLimiter(5, 3_000, 20, 600_000);
    for (let i = 0; i < 5; i++) {
      expect(call(limiter, '5.5.5.5').passed).toBe(true);
    }
  });

  it('blocks on the 6th request within burst window', () => {
    const limiter = createDualRateLimiter(5, 3_000, 20, 600_000);
    for (let i = 0; i < 5; i++) call(limiter, '5.5.5.6');
    const blocked = call(limiter, '5.5.5.6');
    expect(blocked.passed).toBe(false);
    expect(blocked.status).toBe(429);
  });

  it('resets burst after burst window and allows again', () => {
    const limiter = createDualRateLimiter(5, 3_000, 20, 600_000);
    for (let i = 0; i < 5; i++) call(limiter, '5.5.5.7');
    expect(call(limiter, '5.5.5.7').passed).toBe(false);
    vi.advanceTimersByTime(3_001); // burst window expires
    expect(call(limiter, '5.5.5.7').passed).toBe(true);
  });

  it('blocks on the sliding window limit (20 reqs in 10 min)', () => {
    // Use a large burst (100) so only sliding window triggers
    const limiter = createDualRateLimiter(100, 1_000, 5, 60_000);
    for (let i = 0; i < 5; i++) {
      vi.advanceTimersByTime(100); // spread requests within sliding window
      call(limiter, '5.5.5.8');
    }
    const blocked = call(limiter, '5.5.5.8');
    expect(blocked.passed).toBe(false);
    expect(blocked.status).toBe(429);
  });

  it('allows after sliding window fully expires', () => {
    const limiter = createDualRateLimiter(100, 1_000, 3, 5_000);
    for (let i = 0; i < 3; i++) call(limiter, '5.5.5.9');
    expect(call(limiter, '5.5.5.9').passed).toBe(false);
    vi.advanceTimersByTime(5_001); // sliding window expires
    expect(call(limiter, '5.5.5.9').passed).toBe(true);
  });

  it('different IPs are isolated in dual limiter', () => {
    const limiter = createDualRateLimiter(2, 3_000, 10, 60_000);
    call(limiter, '6.6.6.1');
    call(limiter, '6.6.6.1');
    expect(call(limiter, '6.6.6.1').passed).toBe(false);
    expect(call(limiter, '6.6.6.2').passed).toBe(true); // different IP
  });
});
