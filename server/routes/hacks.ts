/**
 * Clean-air intervention library route (`GET /api/hacks`) backed by `data/hacks.json`.
 */
import { Router } from 'express';
import { loadHacksLibrary } from '../../lib/data-tools.ts';

/** Creates the `/api/hacks` router. */
export function createHacksRouter(): Router {
  const router = Router();
  router.get('/hacks', (_req, res) => {
    res.json({ hacks: loadHacksLibrary() });
  });
  return router;
}
