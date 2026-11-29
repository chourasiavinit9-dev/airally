/**
 * Per-app rate limiter factory preserving isolated in-memory IP buckets across
 * separate `createApp()` test and runtime server instances.
 */
import type { RequestHandler } from 'express';
import { createDualRateLimiter, createRateLimiter } from '../security.ts';

/** Rate-limiter middleware set bound to a single Express app instance. */
export interface ApiRateLimiters {
  globalApiLimiter: RequestHandler;
  planLimiter: RequestHandler;
  roomAuditLimiter: RequestHandler;
  geocodeLimiter: RequestHandler;
  routeLimiter: RequestHandler;
  assistantLimiter: RequestHandler;
}

/** Instantiates isolated per-route and global API rate limiters with baseline thresholds. */
export function createApiRateLimiters(): ApiRateLimiters {
  return {
    globalApiLimiter: createRateLimiter(120, 60_000),
    // Routes that call paid LLMs or third-party APIs get dual burst+sliding rate limits.
    planLimiter: createDualRateLimiter(5, 3_000, 10, 60_000),
    roomAuditLimiter: createDualRateLimiter(10, 3_000, 15, 60_000),
    geocodeLimiter: createRateLimiter(30, 60_000),
    routeLimiter: createRateLimiter(20, 60_000),
    assistantLimiter: createRateLimiter(10, 60_000),
  };
}
