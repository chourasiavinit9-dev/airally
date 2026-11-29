/**
 * Live/demo air quality and 24-hour meteorological forecast route (`GET /api/air-quality`).
 */
import { Router } from 'express';
import { getAirQualityAndForecast } from '../../lib/data-tools.ts';
import { asyncHandler } from '../middleware/asyncHandler.ts';
import { parseCoordinate } from '../security.ts';

/** Creates the `/api/air-quality` router. */
export function createAirQualityRouter(): Router {
  const router = Router();

  router.get(
    '/air-quality',
    asyncHandler(async (req, res) => {
      const lat = parseCoordinate(req.query.lat, -90, 90);
      const lng = parseCoordinate(req.query.lng, -180, 180);
      if (lat === null || lng === null) {
        return res.status(400).json({ error: 'Valid lat and lng query parameters are required.' });
      }
      const snapshot = await getAirQualityAndForecast(lat, lng, {
        forceDemo: req.query.demo === 'true',
      });
      return res.json(snapshot);
    }),
  );

  return router;
}
