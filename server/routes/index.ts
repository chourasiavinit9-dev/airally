/**
 * Central API route composer mounting all resource routers under `/api` followed by
 * the JSON 404 catch-all so unknown API endpoints never fall through to the SPA shell.
 */
import type { Express } from 'express';
import type { ApiRateLimiters } from '../middleware/rateLimiters.ts';
import { createAirQualityRouter } from './airQuality.ts';
import { createAiStatusRouter } from './aiStatus.ts';
import { createAssistantRouter } from './assistant.ts';
import { createCommunityRouter } from './community.ts';
import { createDemoFamilyRouter } from './demoFamily.ts';
import { createGeocodeRouter } from './geocode.ts';
import { createGuidanceRouter } from './guidance.ts';
import { createHacksRouter } from './hacks.ts';
import { createHealthRouter } from './health.ts';
import { createPlanRouter } from './plan.ts';
import { createRoomAuditRouter } from './roomAudit.ts';
import { createRouteDistanceRouter } from './routeDistance.ts';

/** Registers every `/api/*` resource router and the unknown `/api` JSON 404 handler. */
export function registerApiRoutes(app: Express, limiters: ApiRateLimiters): void {
  app.use('/api', createHealthRouter());
  app.use('/api', createAiStatusRouter());
  app.use('/api', createDemoFamilyRouter());
  app.use('/api', createGeocodeRouter(limiters.geocodeLimiter));
  app.use('/api', createAirQualityRouter());
  app.use('/api', createHacksRouter());
  app.use('/api', createCommunityRouter());
  app.use('/api', createGuidanceRouter());
  app.use('/api', createRouteDistanceRouter(limiters.routeLimiter));
  app.use('/api', createPlanRouter(limiters.planLimiter));
  app.use('/api', createRoomAuditRouter(limiters.roomAuditLimiter));
  app.use('/api', createAssistantRouter(limiters.assistantLimiter));

  // Unknown API routes must return JSON, not the SPA shell.
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });
}
