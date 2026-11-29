/**
 * AirAlly Express HTTP API gateway and production SPA/PWA server.
 *
 * Mounts security headers, IP rate limiters, Zod-validated endpoints (`/api/plan`,
 * `/api/room-audit`, `/api/assistant`, `/api/air-quality`, `/api/geocode`, etc.),
 * and static/Vite client serving while keeping all API keys strictly server-side.
 */
import 'dotenv/config';
import express, {
  type ErrorRequestHandler,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import multer from 'multer';
import { z } from 'zod';
import {
  getAirQualityAndForecast,
  loadCommunityDemo,
  loadDemoSmogSeed,
  loadHacksLibrary,
  reverseGeocodeCoords,
  searchCities,
} from './lib/data-tools.ts';
import { AirAllyError, toHttpErrorResponse, ValidationError } from './lib/errors.ts';
import { logger, summarizeError } from './lib/logger.ts';
import { answerWithAssistant, AssistantRequestSchema } from './lib/assistant.ts';
import { guardFreeText } from './lib/inputGuard.ts';
import { getAiStatus } from './lib/llm/provider.ts';
import { generateSmartDailyPlan } from './lib/plan-engine.ts';
import { auditRoomPhoto } from './lib/room-auditor.ts';
import {
  HouseholdProfileSchema,
  OfflineGuidanceSchema,
  type OfflineGuidance,
} from './lib/types.ts';
import {
  createDualRateLimiter,
  createRateLimiter,
  detectImageType,
  parseCoordinate,
  securityHeaders,
  stripControlChars,
} from './server/security.ts';

const DEFAULT_SERVER_PORT = 3000;
const PORT = Number(process.env.PORT || DEFAULT_SERVER_PORT);
const isProduction = process.env.NODE_ENV === 'production';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const JSON_BODY_LIMIT = '100kb';
const ROUTE_DISTANCE_TIMEOUT_MS = 5_000;
const GUIDANCE_CACHE_MAX_AGE_SECONDS = 3_600;
const IMMUTABLE_ASSETS_MAX_AGE_SECONDS = 31_536_000;
const UNSUPPORTED_PHOTO_MESSAGE = 'Only JPG and PNG room photos are supported.';

// RAM-only storage (max 5 MB, JPEG/PNG only) so photos are never written to disk.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'image/jpeg' || file.mimetype === 'image/png') {
      cb(null, true);
    } else {
      cb(new Error(UNSUPPORTED_PHOTO_MESSAGE));
    }
  },
});

const PlanRequestSchema = z.object({
  profile: HouseholdProfileSchema,
  forceDemo: z.boolean().optional().default(false),
  aqiStandard: z.enum(['india', 'us']).optional().default('india'),
  voiceNote: z.string().max(300).transform(stripControlChars).optional(),
});

// Sample ids are validated for shape here; auditRoomPhoto checks them against its own allowlist.
const SampleIdSchema = z
  .string()
  .regex(/^[a-z0-9_-]{1,40}$/i)
  .optional();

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

/** Express 4 does not catch rejected promises; this forwards them to the error handler. */
const asyncHandler =
  (handler: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    handler(req, res).catch(next);
  };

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

const handlePhotoUpload: RequestHandler = (req, res, next) => {
  upload.single('photo')(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      const message =
        err.code === 'LIMIT_FILE_SIZE' ? 'Photo is larger than 5 MB.' : 'Invalid photo upload.';
      return res.status(400).json({ error: message });
    }
    if (err instanceof Error && err.message === UNSUPPORTED_PHOTO_MESSAGE) {
      return res.status(400).json({ error: UNSUPPORTED_PHOTO_MESSAGE });
    }
    return next(err);
  });
};

const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) return next(err);
  const mapped = toHttpErrorResponse(err);
  if (mapped.shouldLogUnhandled) {
    logger.error('[server] Unhandled error:', summarizeError(err));
  }
  if (mapped.headers) {
    for (const [header, value] of Object.entries(mapped.headers)) {
      res.setHeader(header, value);
    }
  }
  res.status(mapped.status).json(mapped.body);
};

/** Options controlling whether `createApp()` attaches the frontend Vite/static handler. */
export interface CreateAppOptions {
  /** Serve the React client (Vite in dev, dist/ in production). Tests pass false. */
  serveClient?: boolean;
}

/**
 * Constructs and configures the Express application instance without binding a port.
 * Used directly by both the production server entrypoint and integration test suites.
 */
export async function createApp({ serveClient = true }: CreateAppOptions = {}) {
  const app = express();
  app.disable('x-powered-by');

  const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 0);
  if (trustProxyHops > 0) app.set('trust proxy', trustProxyHops);

  app.use(securityHeaders(isProduction));
  app.use(express.json({ limit: JSON_BODY_LIMIT }));
  app.use('/api', createRateLimiter(120, 60_000));

  // Routes that call paid LLMs or third-party APIs get dual burst+sliding rate limits.
  const planLimiter = createDualRateLimiter(5, 3_000, 10, 60_000);
  const roomAuditLimiter = createDualRateLimiter(10, 3_000, 15, 60_000);
  const geocodeLimiter = createRateLimiter(30, 60_000);
  const routeLimiter = createRateLimiter(20, 60_000);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Safe GenAI readiness check: uses env presence only, never exposes keys or model names.
  app.get('/api/ai-status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getAiStatus());
  });

  app.get('/api/demo-family', (_req, res) => {
    const seed = loadDemoSmogSeed();
    res.json({ profile: seed.demoFamily, scenarioNote: seed.scenarioNote });
  });

  app.get(
    '/api/geocode',
    geocodeLimiter,
    asyncHandler(async (req, res) => {
      const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
      const q = rawQ ? guardFreeText(rawQ, 80).sanitised : '';
      res.json(await searchCities(q));
    }),
  );

  app.get(
    '/api/reverse-geocode',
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

  app.get(
    '/api/air-quality',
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

  app.get('/api/hacks', (_req, res) => {
    res.json({ hacks: loadHacksLibrary() });
  });

  app.get('/api/community', (_req, res) => {
    res.json(loadCommunityDemo());
  });

  app.get('/api/guidance', (_req, res) => {
    try {
      res.setHeader('Cache-Control', `public, max-age=${GUIDANCE_CACHE_MAX_AGE_SECONDS}`);
      return res.json(loadGuidance());
    } catch (err: unknown) {
      logger.warn('[guidance] unavailable:', summarizeError(err));
      return res.status(404).json({ error: 'Offline guidance file missing.' });
    }
  });

  // Optional server-side distance lookup, only when OPENROUTESERVICE_API_KEY is configured.
  app.get(
    '/api/route-distance',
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

      try {
        const url = `https://api.heigit.org/openrouteservice/v2/directions/${ROUTE_PROFILES[mode]}?start=${startLng},${startLat}&end=${endLng},${endLat}`;
        const resp = await fetch(url, {
          headers: { Authorization: key, Accept: 'application/geo+json, application/json' },
          signal: AbortSignal.timeout(ROUTE_DISTANCE_TIMEOUT_MS),
        });
        if (!resp.ok) {
          return res.json({ available: false, reason: 'Routing provider returned non-OK status.' });
        }
        const parsed = OpenRouteResponseSchema.safeParse(await resp.json());
        const meters = parsed.success
          ? parsed.data.features?.[0]?.properties?.summary?.distance
          : undefined;
        if (typeof meters === 'number' && Number.isFinite(meters)) {
          return res.json({ available: true, distanceKm: Math.round((meters / 1000) * 10) / 10 });
        }
        return res.json({ available: false, reason: 'No route summary returned.' });
      } catch (err: unknown) {
        logger.warn('[route-distance] upstream lookup failed:', summarizeError(err));
        return res.json({ available: false, reason: 'Routing request timed out.' });
      }
    }),
  );

  app.post(
    '/api/plan',
    planLimiter,
    asyncHandler(async (req, res) => {
      const parsed = PlanRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Invalid household profile payload.',
          details: parsed.error.flatten(),
        });
      }
      const result = await generateSmartDailyPlan(parsed.data.profile, {
        forceDemo: parsed.data.forceDemo,
        aqiStandard: parsed.data.aqiStandard,
        voiceNote: parsed.data.voiceNote,
      });
      return res.json(result);
    }),
  );

  app.post(
    '/api/room-audit',
    roomAuditLimiter,
    handlePhotoUpload,
    asyncHandler(async (req, res) => {
      const file = req.file;
      try {
        const sampleId = SampleIdSchema.safeParse(req.body?.sampleId);
        if (!sampleId.success) {
          return res.status(400).json({ error: 'Invalid demo room id.' });
        }
        if (!file && !sampleId.data) {
          return res
            .status(400)
            .json({ error: 'Upload a JPG/PNG room photo (max 5 MB) or select a demo room.' });
        }

        // Trust the file signature, not the client-declared MIME type.
        const detectedType = file ? detectImageType(file.buffer) : undefined;
        if (file && !detectedType) {
          return res.status(400).json({ error: UNSUPPORTED_PHOTO_MESSAGE });
        }

        const result = await auditRoomPhoto({
          buffer: file?.buffer,
          mimeType: detectedType ?? undefined,
          sampleId: sampleId.data,
        });
        return res.json(result);
      } finally {
        // Best-effort: overwrite the uploaded bytes before the request ends. Nothing is written to disk.
        file?.buffer.fill(0);
      }
    }),
  );

  // ── /api/assistant — grounded conversational air-quality assistant ────────
  const assistantLimiter = createRateLimiter(10, 60_000);

  app.post(
    '/api/assistant',
    assistantLimiter,
    asyncHandler(async (req, res) => {
      const parsed = AssistantRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        const firstPath = parsed.error.issues[0]?.path.join('.') ?? '';
        const firstCode = parsed.error.issues[0]?.code;
        if (!process.env.VITEST) {
          logger.warn('[assistant] validation rejected:', firstPath, firstCode ?? 'invalid');
        }
        const rawMsg = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
        const friendlyError =
          rawMsg.length === 0
            ? 'Please enter a question first.'
            : rawMsg.length > 500
              ? 'Please keep your question under 500 characters.'
              : firstPath.includes('lat') || firstPath.includes('lng')
                ? 'Location coordinates look invalid. Please re-select your city.'
                : 'Invalid question payload. Please try again.';
        return res.status(400).json({ error: friendlyError });
      }
      try {
        const result = await answerWithAssistant(parsed.data);
        return res.json(result);
      } catch (err: unknown) {
        if (err instanceof AirAllyError) throw err;
        logger.error('[assistant] request failed:', summarizeError(err));
        return res.status(500).json({ error: 'Assistant request failed. Please try again.' });
      }
    }),
  );

  // Unknown API routes must return JSON, not the SPA shell.
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  if (serveClient) {
    if (!isProduction) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      app.use(
        express.static(distDir, {
          setHeaders(res, filePath) {
            // Vite fingerprints files under /assets, so they can be cached forever; everything else revalidates.
            const immutable = filePath.includes(`${path.sep}assets${path.sep}`);
            res.setHeader(
              'Cache-Control',
              immutable
                ? `public, max-age=${IMMUTABLE_ASSETS_MAX_AGE_SECONDS}, immutable`
                : 'no-cache',
            );
          },
        }),
      );
      app.get('*', (_req: Request, res: Response) => {
        const indexFile = path.join(distDir, 'index.html');
        if (fs.existsSync(indexFile)) {
          res.setHeader('Cache-Control', 'no-cache');
          res.sendFile(indexFile);
        } else {
          res.status(404).send('Build output missing. Run npm run build first.');
        }
      });
    }
  }

  app.use(errorHandler);
  return app;
}

const isEntryPoint =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntryPoint) {
  createApp()
    .then((app) => {
      app.listen(PORT, '0.0.0.0', () => {
        logger.info(`AirAlly server listening on http://0.0.0.0:${PORT}`);
      });
    })
    .catch((err: unknown) => {
      logger.error('Failed to start server:', summarizeError(err));
      process.exit(1);
    });
}
