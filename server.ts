/**
 * AirAlly Express HTTP API gateway and production SPA/PWA server.
 *
 * Mounts security headers, IP rate limiters, modular `/api/*` resource routers
 * (`server/routes/`), middleware (`server/middleware/`), and static/Vite client serving
 * while keeping all API keys strictly server-side.
 */
import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { logger, summarizeError } from './lib/logger.ts';
import {
  attachClientSpa,
  createApiRateLimiters,
  errorHandler,
  securityHeaders,
} from './server/middleware/index.ts';
import { registerApiRoutes } from './server/routes/index.ts';

const DEFAULT_SERVER_PORT = 3000;
const PORT = Number(process.env.PORT || DEFAULT_SERVER_PORT);
const isProduction = process.env.NODE_ENV === 'production';
const JSON_BODY_LIMIT = '100kb';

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

  const limiters = createApiRateLimiters();
  app.use('/api', limiters.globalApiLimiter);
  registerApiRoutes(app, limiters);

  if (serveClient) {
    await attachClientSpa(app, isProduction);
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
