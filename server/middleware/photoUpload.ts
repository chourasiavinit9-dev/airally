/**
 * RAM-only Multer upload middleware for `/api/room-audit` enforcing the 5 MB photo cap
 * and JPEG/PNG MIME filter before magic-byte verification runs.
 */
import type { RequestHandler } from 'express';
import multer from 'multer';

/** Maximum allowed uploaded room photo size in bytes (5 MB). */
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

/** Client-facing error message for unsupported photo formats. */
export const UNSUPPORTED_PHOTO_MESSAGE = 'Only JPG and PNG room photos are supported.';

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

/** Wraps `upload.single('photo')` to return consistent JSON 400 validation errors. */
export const handlePhotoUpload: RequestHandler = (req, res, next) => {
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
