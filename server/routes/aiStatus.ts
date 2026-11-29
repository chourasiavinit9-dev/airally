/**
 * GenAI capability readiness route (`GET /api/ai-status`) returning provider availability
 * strictly from server environment presence without exposing keys or model identifiers.
 */
import { Router } from 'express';
import { getAiStatus } from '../../lib/llm/provider.ts';

/** Creates the `/api/ai-status` router. */
export function createAiStatusRouter(): Router {
  const router = Router();
  // Safe GenAI readiness check: uses env presence only, never exposes keys or model names.
  router.get('/ai-status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getAiStatus());
  });
  return router;
}
