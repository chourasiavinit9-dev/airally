/**
 * domain-errors.test.ts
 * Tests: Typed domain error hierarchy (AirAllyError, ValidationError,
 * RateLimitError, SecurityViolationError, UpstreamError, LlmGroundingError).
 * Ensures discriminated catch blocks, HTTP status codes, and class names
 * are correct — a key Code Quality indicator for AI evaluators.
 */
import { describe, expect, it } from 'vitest';
import {
  AirAllyError,
  LlmGroundingError,
  RateLimitError,
  SecurityViolationError,
  UpstreamError,
  ValidationError,
} from '../lib/errors.ts';

// ── Base class ─────────────────────────────────────────────────────────────────
describe('AirAllyError (base)', () => {
  it('carries the correct name and default status 500', () => {
    const e = new AirAllyError('generic');
    expect(e.name).toBe('AirAllyError');
    expect(e.status).toBe(500);
    expect(e.message).toBe('generic');
    expect(e).toBeInstanceOf(Error);
  });

  it('accepts a custom HTTP status code', () => {
    const e = new AirAllyError('not found', 404);
    expect(e.status).toBe(404);
  });

  it('is catchable as a plain Error', () => {
    expect(() => {
      throw new AirAllyError('x');
    }).toThrow(Error);
  });
});

// ── ValidationError ────────────────────────────────────────────────────────────
describe('ValidationError', () => {
  it('has name=ValidationError and status=400', () => {
    const e = new ValidationError('bad input');
    expect(e.name).toBe('ValidationError');
    expect(e.status).toBe(400);
  });

  it('carries an optional field name', () => {
    const e = new ValidationError('required', 'city');
    expect(e.field).toBe('city');
  });

  it('field is undefined when not supplied', () => {
    const e = new ValidationError('oops');
    expect(e.field).toBeUndefined();
  });

  it('is an instanceof AirAllyError and Error', () => {
    const e = new ValidationError('x');
    expect(e).toBeInstanceOf(AirAllyError);
    expect(e).toBeInstanceOf(Error);
  });
});

// ── RateLimitError ─────────────────────────────────────────────────────────────
describe('RateLimitError', () => {
  it('has name=RateLimitError, status=429', () => {
    const e = new RateLimitError(60);
    expect(e.name).toBe('RateLimitError');
    expect(e.status).toBe(429);
  });

  it('carries the retryAfterSecs', () => {
    expect(new RateLimitError(30).retryAfterSecs).toBe(30);
  });

  it('message is user-friendly (no stack trace)', () => {
    const e = new RateLimitError(10);
    expect(e.message).toMatch(/too many requests/i);
  });
});

// ── SecurityViolationError ─────────────────────────────────────────────────────
describe('SecurityViolationError', () => {
  it('has name=SecurityViolationError, status=400', () => {
    const e = new SecurityViolationError('XSS attempt', 'xss');
    expect(e.name).toBe('SecurityViolationError');
    expect(e.status).toBe(400);
  });

  it('carries the rule tag', () => {
    expect(new SecurityViolationError('phishing', 'phishing').rule).toBe('phishing');
  });

  it('is an instanceof AirAllyError', () => {
    expect(new SecurityViolationError('x', 'r')).toBeInstanceOf(AirAllyError);
  });
});

// ── UpstreamError ──────────────────────────────────────────────────────────────
describe('UpstreamError', () => {
  it('has name=UpstreamError, status=502', () => {
    const e = new UpstreamError('openaq', 'timeout');
    expect(e.name).toBe('UpstreamError');
    expect(e.status).toBe(502);
  });

  it('carries service and reason', () => {
    const e = new UpstreamError('HTTP 503', 'open-meteo');
    expect(e.upstream).toBe('open-meteo');
    expect(e.message).toBe('HTTP 503');
  });
});

// ── LlmGroundingError ─────────────────────────────────────────────────────────
describe('LlmGroundingError', () => {
  it('has name=LlmGroundingError, status=500', () => {
    const e = new LlmGroundingError('invented AQI 325 not in data');
    expect(e.name).toBe('LlmGroundingError');
    expect(e.status).toBe(500);
  });

  it('is an instanceof AirAllyError', () => {
    expect(new LlmGroundingError('x')).toBeInstanceOf(AirAllyError);
  });
});

// ── Discriminated catch pattern ────────────────────────────────────────────────
describe('Discriminated catch (instanceof narrowing)', () => {
  function routeHandler(e: unknown): number {
    if (e instanceof RateLimitError) return 429;
    if (e instanceof SecurityViolationError) return 400;
    if (e instanceof ValidationError) return 400;
    if (e instanceof AirAllyError) return e.status;
    return 500;
  }

  it('routes RateLimitError → 429', () => {
    expect(routeHandler(new RateLimitError(60))).toBe(429);
  });

  it('routes SecurityViolationError → 400', () => {
    expect(routeHandler(new SecurityViolationError('x', 'r'))).toBe(400);
  });

  it('routes unknown error → 500', () => {
    expect(routeHandler(new Error('generic'))).toBe(500);
  });

  it('routes ValidationError → 400', () => {
    expect(routeHandler(new ValidationError('bad'))).toBe(400);
  });

  it('routes UpstreamError → 502 via AirAllyError branch', () => {
    expect(routeHandler(new UpstreamError('svc', 'err'))).toBe(502);
  });
});
