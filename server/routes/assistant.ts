/**
 * Grounded conversational air-quality assistant route (`POST /api/assistant`).
 */
import { Router, type RequestHandler } from 'express';
import { answerWithAssistant, AssistantRequestSchema } from '../../lib/assistant.ts';
import { AirAllyError } from '../../lib/errors.ts';
import { logger, summarizeError } from '../../lib/logger.ts';
import { asyncHandler } from '../middleware/asyncHandler.ts';

function formatAssistantValidationError(firstPath: string, rawMessage: unknown): string {
  const rawMsg = typeof rawMessage === 'string' ? rawMessage.trim() : '';
  if (rawMsg.length === 0) return 'Please enter a question first.';
  if (rawMsg.length > 500) return 'Please keep your question under 500 characters.';
  if (firstPath.includes('lat') || firstPath.includes('lng')) {
    return 'Location coordinates look invalid. Please re-select your city.';
  }
  return 'Invalid question payload. Please try again.';
}

/** Creates the `/api/assistant` router. */
export function createAssistantRouter(assistantLimiter: RequestHandler): Router {
  const router = Router();

  router.post(
    '/assistant',
    assistantLimiter,
    asyncHandler(async (req, res) => {
      const parsed = AssistantRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        const firstPath = parsed.error.issues[0]?.path.join('.') ?? '';
        const firstCode = parsed.error.issues[0]?.code;
        if (!process.env.VITEST) {
          logger.warn('[assistant] validation rejected:', firstPath, firstCode ?? 'invalid');
        }
        return res
          .status(400)
          .json({ error: formatAssistantValidationError(firstPath, req.body?.message) });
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

  return router;
}
