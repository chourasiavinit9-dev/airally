/**
 * Indoor room inspection route (`POST /api/room-audit`) handling memory-only image uploads,
 * JPEG/PNG magic-byte verification, demo hotspot audits, and post-request buffer zeroing.
 */
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { auditRoomPhoto } from '../../lib/room-auditor.ts';
import { asyncHandler } from '../middleware/asyncHandler.ts';
import { handlePhotoUpload, UNSUPPORTED_PHOTO_MESSAGE } from '../middleware/photoUpload.ts';
import { detectImageType } from '../security.ts';

// Sample ids are validated for shape here; auditRoomPhoto checks them against its own allowlist.
const SampleIdSchema = z
  .string()
  .regex(/^[a-z0-9_-]{1,40}$/i)
  .optional();

/** Creates the `/api/room-audit` router. */
export function createRoomAuditRouter(roomAuditLimiter: RequestHandler): Router {
  const router = Router();

  router.post(
    '/room-audit',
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

  return router;
}
