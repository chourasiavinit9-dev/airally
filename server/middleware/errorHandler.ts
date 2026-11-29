/**
 * Terminal Express error-handling middleware mapping domain errors (`AirAllyError`)
 * and unexpected failures into safe, structured JSON responses.
 */
import type { ErrorRequestHandler } from 'express';
import { toHttpErrorResponse } from '../../lib/errors.ts';
import { logger, summarizeError } from '../../lib/logger.ts';

/** Central Express error middleware returning structured JSON error payloads. */
export const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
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
