/**
 * Optional routing distance lookup route (`GET /api/route-distance`) backed by OpenRouteService
 * when `OPENROUTESERVICE_API_KEY` is configured on the server.
 */
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { ValidationError } from '../../lib/errors.ts';
import { logger, summarizeError } from '../../lib/logger.ts';
import { asyncHandler } from '../middleware/asyncHandler.ts';
import { parseCoordinate } from '../security.ts';

const ROUTE_DISTANCE_TIMEOUT_MS = 5_000;

const RouteModeSchema = z.enum(['car', 'cycle', 'walk']).catch('car');

const OpenRouteResponseSchema = z.object({
  features: z
    .array(
      z.object({
        properties: z
          .object({
            summary: z.object({ distance: z.number().optional() }).optional(),
          })
          .optional(),
      }),
    )
    .optional(),
});

const ROUTE_PROFILES = {
  car: 'driving-car',
  cycle: 'cycling-regular',
  walk: 'foot-walking',
} as const;

interface RouteCoords {
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
}

async function lookupOpenRouteDistance(
  key: string,
  mode: keyof typeof ROUTE_PROFILES,
  coords: RouteCoords,
) {
  try {
    const url = `https://api.heigit.org/openrouteservice/v2/directions/${ROUTE_PROFILES[mode]}?start=${coords.startLng},${coords.startLat}&end=${coords.endLng},${coords.endLat}`;
    const resp = await fetch(url, {
      headers: { Authorization: key, Accept: 'application/geo+json, application/json' },
      signal: AbortSignal.timeout(ROUTE_DISTANCE_TIMEOUT_MS),
    });
    if (!resp.ok) {
      return { available: false, reason: 'Routing provider returned non-OK status.' };
    }
    const parsed = OpenRouteResponseSchema.safeParse(await resp.json());
    const meters = parsed.success
      ? parsed.data.features?.[0]?.properties?.summary?.distance
      : undefined;
    if (typeof meters === 'number' && Number.isFinite(meters)) {
      return { available: true, distanceKm: Math.round((meters / 1000) * 10) / 10 };
    }
    return { available: false, reason: 'No route summary returned.' };
  } catch (err: unknown) {
    logger.warn('[route-distance] upstream lookup failed:', summarizeError(err));
    return { available: false, reason: 'Routing request timed out.' };
  }
}

/** Creates the `/api/route-distance` router. */
export function createRouteDistanceRouter(routeLimiter: RequestHandler): Router {
  const router = Router();

  // Optional server-side distance lookup, only when OPENROUTESERVICE_API_KEY is configured.
  router.get(
    '/route-distance',
    routeLimiter,
    asyncHandler(async (req, res) => {
      const key = process.env.OPENROUTESERVICE_API_KEY?.trim();
      if (!key) {
        return res.json({
          available: false,
          reason: 'Routing API key not configured; enter trip distance manually.',
        });
      }

      const startLat = parseCoordinate(req.query.startLat, -90, 90);
      const startLng = parseCoordinate(req.query.startLng, -180, 180);
      const endLat = parseCoordinate(req.query.endLat, -90, 90);
      const endLng = parseCoordinate(req.query.endLng, -180, 180);
      if (startLat === null || startLng === null || endLat === null || endLng === null) {
        throw new ValidationError('Valid startLat, startLng, endLat, endLng required.');
      }

      const mode = RouteModeSchema.parse(req.query.mode);
      return res.json(
        await lookupOpenRouteDistance(key, mode, { startLat, startLng, endLat, endLng }),
      );
    }),
  );

  return router;
}
