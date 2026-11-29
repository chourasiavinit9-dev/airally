/**
 * Daily clean-air plan generation route (`POST /api/plan`) combining Zod payload validation,
 * input sanitization, and GenAI/rule-based exposure planning.
 */
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { generateSmartDailyPlan } from '../../lib/plan-engine.ts';
import { HouseholdProfileSchema } from '../../lib/types.ts';
import { asyncHandler } from '../middleware/asyncHandler.ts';
import { stripControlChars } from '../security.ts';

const PlanRequestSchema = z.object({
  profile: HouseholdProfileSchema,
  forceDemo: z.boolean().optional().default(false),
  aqiStandard: z.enum(['india', 'us']).optional().default('india'),
  voiceNote: z.string().max(300).transform(stripControlChars).optional(),
});

/** Creates the `/api/plan` router. */
export function createPlanRouter(planLimiter: RequestHandler): Router {
  const router = Router();

  router.post(
    '/plan',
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

  return router;
}
