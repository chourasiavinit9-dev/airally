/**
 * Client SPA middleware attaching Vite HMR in development or hardened `dist/` static asset
 * serving and SPA fallback in production.
 */
import express, { type Express, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';

const IMMUTABLE_ASSETS_MAX_AGE_SECONDS = 31_536_000;

/** Mounts development Vite middleware or production static assets and SPA `index.html` fallback. */
export async function attachClientSpa(app: Express, isProduction: boolean): Promise<void> {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
    return;
  }

  const distDir = path.resolve(process.cwd(), 'dist');
  app.use(
    express.static(distDir, {
      setHeaders(res, filePath) {
        // Vite fingerprints files under /assets, so they can be cached forever; everything else revalidates.
        const immutable = filePath.includes(`${path.sep}assets${path.sep}`);
        res.setHeader(
          'Cache-Control',
          immutable ? `public, max-age=${IMMUTABLE_ASSETS_MAX_AGE_SECONDS}, immutable` : 'no-cache',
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
