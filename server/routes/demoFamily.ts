/**
 * Demo household preset route (`GET /api/demo-family`) serving the seeded Asansol family profile.
 */
import { Router } from 'express';
import { loadDemoSmogSeed } from '../../lib/data-tools.ts';

/** Creates the `/api/demo-family` router. */
export function createDemoFamilyRouter(): Router {
  const router = Router();
  router.get('/demo-family', (_req, res) => {
    const seed = loadDemoSmogSeed();
    res.json({ profile: seed.demoFamily, scenarioNote: seed.scenarioNote });
  });
  return router;
}
