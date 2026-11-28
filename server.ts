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
import { AirAllyError, SecurityViolationError } from './lib/errors.ts';
import { guardFreeText } from './lib/inputGuard.ts';
import { generateSmartDailyPlan } from './lib/plan-engine.ts';
import { auditRoomPhoto } from './lib/room-auditor.ts';
import { HouseholdProfileSchema } from './lib/types.ts';
import {
  createDualRateLimiter,
  createRateLimiter,
  detectImageType,
  parseCoordinate,
  securityHeaders,
  stripControlChars,
} from './server/security.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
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
const SampleIdSchema = z.string().regex(/^[a-z0-9_-]{1,40}$/i).optional();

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

let guidanceCache: unknown;
function loadGuidance(): unknown {
  if (guidanceCache === undefined) {
    const guidancePath = path.resolve(process.cwd(), 'data/guidance.json');
    guidanceCache = JSON.parse(fs.readFileSync(guidancePath, 'utf-8'));
  }
  return guidanceCache;
}

/**
 * Rule-based assistant reply — zero API-key path.
 * Keeps all responses factual and health-conservative.
 */
function buildAssistantReply(
  message: string,
  ctx: { city: string; pm25: number | null; lang: string }
): string {
  const q = message.toLowerCase();
  const { city, pm25, lang } = ctx;
  const pm25Str = pm25 !== null ? `${pm25.toFixed(1)} µg/m³` : 'unknown';

  const isHi = lang === 'hi';
  const isBn = lang === 'bn';

  const replies: Array<[RegExp, string, string, string]> = [
    // [pattern, en, hi, bn]
    [
      /aqi|air quality|pm2\.?5|pollution/i,
      `Current PM2.5 in ${city} is ${pm25Str}. Check the Widgets tab for the full AQI gauge and hourly forecast.`,
      `${city} में वर्तमान PM2.5 ${pm25Str} है। पूरे AQI गेज के लिए Widgets टैब देखें।`,
      `${city}-এ বর্তমান PM2.5 হলো ${pm25Str}। পূর্ণ AQI গেজের জন্য Widgets ট্যাব দেখুন।`,
    ],
    [
      /mask|n95|ffp2|respirator/i,
      `A well-fitted N95, FFP2, or KF94 respirator cuts outdoor PM2.5 exposure by 65–85% (illustrative). The Plan tab shows when to wear one today.`,
      `अच्छी तरह फिट N95/FFP2/KF94 मास्क बाहरी PM2.5 एक्सपोज़र को 65–85% तक घटाता है (अनुमानित)। Plan टैब देखें।`,
      `ভালোভাবে ফিট N95/FFP2/KF94 মাস্ক বাইরের PM2.5 এক্সপোজার ৬৫–৮৫% পর্যন্ত কমায় (আনুমানিক)। Plan ট্যাব দেখুন।`,
    ],
    [
      /window|ventilat|indoor|seal/i,
      `Keeping windows shut during inversion peaks can cut indoor PM2.5 by 15–30% (illustrative). The Plan tab lists the safest hours to ventilate.`,
      `इन्वर्जन पीक के दौरान खिड़कियाँ बंद रखने से इनडोर PM2.5 15–30% कम होता है (अनुमानित)।`,
      `ইনভার্শন পিকের সময় জানালা বন্ধ রাখলে ইনডোর PM2.5 ১৫–৩০% কমে (আনুমানিক)।`,
    ],
    [
      /child|school|kid|student/i,
      `School Mode (the graduation-cap button) gives a one-screen daily air brief for parents, drivers, and teachers.`,
      `School Mode बटन (ग्रेजुएशन कैप) अभिभावकों, ड्राइवर और शिक्षकों के लिए दैनिक वायु गाइड देता है।`,
      `School Mode বাটন (গ্র্যাজুয়েশন ক্যাপ) অভিভাবক, ড্রাইভার ও শিক্ষকদের জন্য দৈনিক বায়ু গাইড দেয়।`,
    ],
    [
      /exercise|outdoor|walk|run|commut/i,
      `The cleanest outdoor window is shown in the Plan tab. Avoid 6–10 AM when inversions trap pollution near the ground.`,
      `Plan टैब में सबसे स्वच्छ बाहरी समय दिखाया जाता है। 6–10 AM के बीच बाहर जाने से बचें।`,
      `Plan ট্যাবে সবচেয়ে পরিষ্কার বাইরের সময় দেখানো হয়। সকাল ৬–১০টায় বাহিরে যাওয়া এড়ান।`,
    ],
    [
      /purifier|filter|hepa/i,
      `A HEPA air purifier for a 15–20 m² room can remove 85–99% of PM2.5 particles. The Air Hacks tab lists budget options starting from ₹5,000.`,
      `15–20 m² कमरे के लिए HEPA पुरीफायर 85–99% PM2.5 कण हटाता है। Air Hacks टैब देखें।`,
      `১৫–২০ m² ঘরের জন্য HEPA পিউরিফায়ার ৮৫–৯৯% PM2.5 কণা সরায়। Air Hacks ট্যাব দেখুন।`,
    ],
    [
      /symptom|cough|breathless|wheeze|chest/i,
      `These are possible health symptoms. This app gives environmental guidance only — not medical advice. For breathlessness, chest pain, or severe wheeze, seek medical care promptly.`,
      `ये स्वास्थ्य लक्षण हो सकते हैं। यह ऐप केवल पर्यावरण मार्गदर्शन देता है — चिकित्सा सलाह नहीं। सांस फूलने पर तुरंत डॉक्टर से मिलें।`,
      `এগুলো সম্ভাব্য স্বাস্থ্য উপসর্গ। এই অ্যাপ শুধু পরিবেশগত নির্দেশিকা দেয়—চিকিৎসা পরামর্শ নয়। শ্বাসকষ্ট হলে দ্রুত ডাক্তারের কাছে যান।`,
    ],
  ];

  for (const [pattern, en, hi, bn] of replies) {
    if (pattern.test(q)) {
      return isHi ? hi : isBn ? bn : en;
    }
  }

  // Generic fallback
  if (isHi) return `मैं AirAlly हूँ — ${city} की हवा की गुणवत्ता के बारे में आपकी मदद करता हूँ। Plan, Widgets, Air Hacks और Room Audit टैब देखें।`;
  if (isBn) return `আমি AirAlly — ${city}-এর বায়ু মান সম্পর্কে আপনাকে সাহায্য করি। Plan, Widgets, Air Hacks এবং Room Audit ট্যাব দেখুন।`;
  return `I'm AirAlly — your air quality assistant for ${city}. Try the Plan, Widgets, Air Hacks, or Room Audit tabs for specific guidance.`;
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
  if (err instanceof SecurityViolationError) {
    return res.status(err.status).json({ error: err.message, rule: err.rule });
  }
  if (err instanceof AirAllyError) {
    return res.status(err.status).json({ error: err.message });
  }
  const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) {
    console.error('[server] Unhandled error:', err);
  }
  res.status(status).json({
    error: status === 500 ? 'Something went wrong. Please try again.' : 'Invalid request.',
  });
};

export interface CreateAppOptions {
  /** Serve the React client (Vite in dev, dist/ in production). Tests pass false. */
  serveClient?: boolean;
}

export async function createApp({ serveClient = true }: CreateAppOptions = {}) {
  const app = express();
  app.disable('x-powered-by');

  const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 0);
  if (trustProxyHops > 0) app.set('trust proxy', trustProxyHops);

  app.use(securityHeaders(isProduction));
  app.use(express.json({ limit: '100kb' }));
  app.use('/api', createRateLimiter(120, 60_000));

  // Routes that call paid LLMs or third-party APIs get dual burst+sliding rate limits.
  const planLimiter = createDualRateLimiter(5, 3_000, 10, 60_000);
  const roomAuditLimiter = createDualRateLimiter(10, 3_000, 15, 60_000);
  const geocodeLimiter = createRateLimiter(30, 60_000);
  const routeLimiter = createRateLimiter(20, 60_000);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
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
      const snapshot = await getAirQualityAndForecast(lat, lng, { forceDemo: req.query.demo === 'true' });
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
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.json(loadGuidance());
    } catch {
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
        return res.status(400).json({ error: 'Valid startLat, startLng, endLat, endLng required.' });
      }

      const mode = typeof req.query.mode === 'string' && Object.hasOwn(ROUTE_PROFILES, req.query.mode)
        ? (req.query.mode as keyof typeof ROUTE_PROFILES)
        : 'car';

      try {
        const url = `https://api.heigit.org/openrouteservice/v2/directions/${ROUTE_PROFILES[mode]}?start=${startLng},${startLat}&end=${endLng},${endLat}`;
        const resp = await fetch(url, {
          headers: { Authorization: key, Accept: 'application/geo+json, application/json' },
          signal: AbortSignal.timeout(5000),
        });
        if (!resp.ok) {
          return res.json({ available: false, reason: 'Routing provider returned non-OK status.' });
        }
        const data = (await resp.json()) as {
          features?: Array<{ properties?: { summary?: { distance?: number } } }>;
        };
        const meters = data.features?.[0]?.properties?.summary?.distance;
        if (typeof meters === 'number' && Number.isFinite(meters)) {
          return res.json({ available: true, distanceKm: Math.round((meters / 1000) * 10) / 10 });
        }
        return res.json({ available: false, reason: 'No route summary returned.' });
      } catch {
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
          return res.status(400).json({ error: 'Upload a JPG/PNG room photo (max 5 MB) or select a demo room.' });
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

  // ── /api/assistant — voice/text chat endpoint ────────────────────────────
  const assistantLimiter = createDualRateLimiter(8, 3_000, 20, 60_000);

  const AssistantRequestSchema = z.object({
    message: z.string().min(1).max(500),
    lang: z.enum(['en', 'hi', 'bn'] as const).default('en'),
    profile: HouseholdProfileSchema.optional(),
    airQuality: z.record(z.string(), z.unknown()).optional(),
    plan: z.record(z.string(), z.unknown()).optional(),
  });

  app.post(
    '/api/assistant',
    assistantLimiter,
    asyncHandler(async (req, res) => {
      const parsed = AssistantRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid request payload.', details: parsed.error.flatten() });
      }

      const { message, lang, profile, airQuality } = parsed.data;

      // Security gate — guardFreeText throws SecurityViolationError on violations
      const guard = guardFreeText(message, 500);

      const city = profile?.city ?? 'your city';
      const pm25 = typeof (airQuality as Record<string, unknown> | undefined)?.pm25 === 'number'
        ? (airQuality as Record<string, number>).pm25
        : null;

      // Rule-based assistant (zero API-key path)
      const ruleReply = buildAssistantReply(guard.sanitised, { city, pm25, lang });
      return res.json({ reply: ruleReply, source: 'rule-based' });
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
            res.setHeader('Cache-Control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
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
  typeof process.argv[1] === 'string' && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntryPoint) {
  createApp()
    .then((app) => {
      app.listen(PORT, '0.0.0.0', () => {
        console.log(`AirAlly server listening on http://0.0.0.0:${PORT}`);
      });
    })
    .catch((err: unknown) => {
      console.error('Failed to start server:', err);
      process.exit(1);
    });
}
