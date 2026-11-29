/**
 * Public-health guidance bundle route (`GET /api/guidance`) serving schema-validated
 * WHO/CPCB advice from `data/guidance.json` with immutable/public cache headers.
 */
import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { logger, summarizeError } from '../../lib/logger.ts';
import { OfflineGuidanceSchema, type OfflineGuidance } from '../../lib/types.ts';

const GUIDANCE_CACHE_MAX_AGE_SECONDS = 3_600;

let guidanceCache: OfflineGuidance | undefined;

function loadGuidance(): OfflineGuidance {
  if (guidanceCache === undefined) {
    const guidancePath = path.resolve(process.cwd(), 'data/guidance.json');
    const raw: unknown = JSON.parse(fs.readFileSync(guidancePath, 'utf-8'));
    const parsed = OfflineGuidanceSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Offline guidance file failed schema validation');
    }
    guidanceCache = parsed.data;
  }
  return guidanceCache;
}

/** Creates the `/api/guidance` router. */
export function createGuidanceRouter(): Router {
  const router = Router();
  router.get('/guidance', (_req, res) => {
    try {
      res.setHeader('Cache-Control', `public, max-age=${GUIDANCE_CACHE_MAX_AGE_SECONDS}`);
      return res.json(loadGuidance());
    } catch (err: unknown) {
      logger.warn('[guidance] unavailable:', summarizeError(err));
      return res.status(404).json({ error: 'Offline guidance file missing.' });
    }
  });
  return router;
}
