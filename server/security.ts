/**
 * Express security middleware and primitive validators: strict production CSP headers,
 * in-memory IP burst/sliding rate limiters, JPEG/PNG magic-byte signature verification,
 * coordinate range parsing, and control-character stripping.
 */
import type { Request, Response, RequestHandler } from 'express';

/**
 * Production CSP. Allows only what the app actually loads:
 * - Google Fonts (CSS + files; connect-src is needed because the service worker re-fetches them)
 * - OpenStreetMap tiles for Leaflet
 * 'unsafe-inline' for styles is required by Leaflet/motion inline style attributes.
 * Frame-ancestors is intentionally omitted so the app can still be embedded in preview tools.
 */
export const CONTENT_SECURITY_POLICY = [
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

/** Adds baseline security headers. CSP is production-only because Vite's dev server injects inline scripts. */
export function securityHeaders(applyCsp: boolean): RequestHandler {
  return (_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(self), microphone=(self), camera=()');
    if (applyCsp) {
      res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    }
    next();
  };
}

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * Small in-memory fixed-window rate limiter (no dependency). Keyed by client IP.
 * Behind a proxy, set TRUST_PROXY_HOPS so req.ip is the real client address.
 */
export function createRateLimiter(maxRequests: number, windowMs: number): RequestHandler {
  const buckets = new Map<string, Bucket>();

  setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }, windowMs).unref();

  return (req, res, next) => {
    const key = req.ip ?? 'unknown';
    const now = Date.now();
    const current = buckets.get(key);

    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    current.count += 1;
    if (current.count > maxRequests) {
      res.setHeader('Retry-After', String(Math.ceil((current.resetAt - now) / 1000)));
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    next();
  };
}

/** Detects JPEG/PNG from file signature, because the client-declared MIME type can be spoofed. */
export function detectImageType(buffer: Buffer): 'image/jpeg' | 'image/png' | null {
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (
    buffer.length > pngSignature.length &&
    buffer.subarray(0, pngSignature.length).equals(pngSignature)
  ) {
    return 'image/png';
  }
  return null;
}

/** Replaces control characters in untrusted free text before it can reach prompts or logs. */
export function stripControlChars(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
}

/** Parses a query-string coordinate; returns null for missing, empty, non-numeric or out-of-range values. */
export function parseCoordinate(value: unknown, min: number, max: number): number | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

interface RequestLog {
  timestamps: number[];
}

/**
 * Dual-layer rate limiter: burst (fixed-window) + sliding-window.
 * Hack2skill requirement: burst 5 req/3s + sliding 20 req/10m for LLM routes.
 * Both layers must pass independently; burst fires first for fast-reject.
 */
export function createDualRateLimiter(
  burstMax: number,
  burstWindowMs: number,
  slideMax: number,
  slideWindowMs: number,
): RequestHandler {
  const burst = new Map<string, Bucket>();
  const slide = new Map<string, RequestLog>();

  setInterval(
    () => {
      const now = Date.now();
      for (const [k, b] of burst) if (b.resetAt <= now) burst.delete(k);
      for (const [k, l] of slide) {
        l.timestamps = l.timestamps.filter((t) => now - t < slideWindowMs);
        if (l.timestamps.length === 0) slide.delete(k);
      }
    },
    Math.min(burstWindowMs, slideWindowMs),
  ).unref();

  return (req: Request, res: Response, next: () => void) => {
    const key = req.ip ?? 'unknown';
    const now = Date.now();

    // Burst window check (fast-reject first)
    const bucket = burst.get(key);
    if (bucket && bucket.resetAt > now && bucket.count >= burstMax) {
      res.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
      res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
      return;
    }

    // Sliding window check
    const log = slide.get(key) ?? { timestamps: [] };
    log.timestamps = log.timestamps.filter((t) => now - t < slideWindowMs);
    if (log.timestamps.length >= slideMax) {
      res.setHeader('Retry-After', String(Math.ceil(slideWindowMs / 1000)));
      res.status(429).json({ error: 'Rate limit exceeded. Please slow down.' });
      return;
    }

    // Allow and record
    log.timestamps.push(now);
    slide.set(key, log);
    if (!bucket || bucket.resetAt <= now) {
      burst.set(key, { count: 1, resetAt: now + burstWindowMs });
    } else {
      bucket.count += 1;
    }
    next();
  };
}
