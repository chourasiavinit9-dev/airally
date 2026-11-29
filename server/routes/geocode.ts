/**
 * Location search and reverse-geocoding routes (`GET /api/geocode`, `GET /api/reverse-geocode`)
 * protected by input sanitization and IP rate limiting.
 */
import { Router, type RequestHandler } from 'express';
import { reverseGeocodeCoords, searchCities } from '../../lib/data-tools.ts';
import { guardFreeText } from '../../lib/inputGuard.ts';
import { asyncHandler } from '../middleware/asyncHandler.ts';
import { parseCoordinate } from '../security.ts';

/** Creates the `/api/geocode` and `/api/reverse-geocode` router. */
export function createGeocodeRouter(geocodeLimiter: RequestHandler): Router {
  const router = Router();

  router.get(
    '/geocode',
    geocodeLimiter,
    asyncHandler(async (req, res) => {
      const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
      const q = rawQ ? guardFreeText(rawQ, 80).sanitised : '';
      res.json(await searchCities(q));
    }),
  );

  router.get(
    '/reverse-geocode',
    geocodeLimiter,
    asyncHandler(async (req, res) => {
      const lat = parseCoordinate(req.query.lat, -90, 90);
      const lng = parseCoordinate(req.query.lng, -180, 180);
      if (lat === null || lng === null) {
        return res.status(400).json({ error: 'Valid lat and lng query parameters are required.' });
      }
      return res.json(await reverseGeocodeCoords(lat, lng));
    }),
  );

  return router;
}
