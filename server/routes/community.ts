/**
 * Community clean-air pledges, leaderboard, and weekly challenges route (`GET /api/community`).
 */
import { Router } from 'express';
import { loadCommunityDemo } from '../../lib/data-tools.ts';

/** Creates the `/api/community` router. */
export function createCommunityRouter(): Router {
  const router = Router();
  router.get('/community', (_req, res) => {
    res.json(loadCommunityDemo());
  });
  return router;
}
