/**
 * Health-check route (`GET /api/health`) used by uptime probes and container checks.
 */
import { Router } from 'express';

/** Creates the `/api/health` router. */
export function createHealthRouter(): Router {
  const router = Router();
  router.get('/health', (_req, res) => {
    res.json({ ok: true });
  });
  return router;
}
