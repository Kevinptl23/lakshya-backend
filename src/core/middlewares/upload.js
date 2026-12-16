import multer from 'multer';
import { fileTypeFromBuffer } from 'file-type';
import { AppError, badRequest } from '../errors.js';
import { hasBadKey } from './sanitize.js';
import { describe } from '../routeDoc.js';

/**
 * File upload (multipart/form-data) with strict checks:
 * - size limit per kind
 * - the real type is detected from the file's bytes, not from its name or the browser
 *
 *   router.post('/', upload('image'), controller)           → req.file (optional)
 *   router.post('/', upload('document', { required: true }), controller)
 *
 * After this middleware: req.file = { buffer, mime, ext, size, originalName }
 * Form text fields are in req.body (JSON fields can be sent as a string in "data").
 */
const MB = 1024 * 1024;

export const FILE_KINDS = {
  image: { maxBytes: 10 * MB, types: ['image/jpeg', 'image/png', 'image/webp'] },
  document: { maxBytes: 20 * MB, types: ['application/pdf'] },
  resume: {
    maxBytes: 5 * MB,
    types: ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  },
  spreadsheet: {
    maxBytes: 10 * MB,
    types: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  },
  // Anything the media library accepts
  media: {
    maxBytes: 20 * MB,
    types: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
  },
};

const tooLarge = (kind) =>
  new AppError(413, 'FILE_TOO_LARGE', `File is too large (max ${FILE_KINDS[kind].maxBytes / MB} MB)`);

export default function upload(kind, { field = 'file', required = false } = {}) {
  const rules = FILE_KINDS[kind];
  if (!rules) throw new Error(`Unknown upload kind "${kind}"`);

  const parser = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: rules.maxBytes, files: 1, fields: 50, fieldSize: 200 * 1024 },
  }).single(field);

  return describe((req, res, next) => {
    parser(req, res, async (err) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') return next(tooLarge(kind));
        if (err instanceof multer.MulterError) return next(badRequest(`Upload problem: ${err.message}`, 'UPLOAD_ERROR'));
        return next(err);
      }

      // Text fields arrive as strings. A JSON "data" field lets the frontend send nested values.
      if (typeof req.body?.data === 'string') {
        try {
          const { data, ...rest } = req.body;
          req.body = { ...rest, ...JSON.parse(data) };
        } catch {
          return next(badRequest('Field "data" must be valid JSON', 'INVALID_JSON'));
        }
      }
      req.body = { ...(req.body ?? {}) }; // multer uses a null-prototype object
      if (hasBadKey(req.body)) return next(badRequest('Invalid characters in request', 'INVALID_INPUT'));

      if (!req.file) {
        return required ? next(badRequest('Please attach a file', 'FILE_REQUIRED')) : next();
      }

      const detected = await fileTypeFromBuffer(req.file.buffer);
      if (!detected || !rules.types.includes(detected.mime)) {
        return next(new AppError(415, 'FILE_TYPE_NOT_ALLOWED', 'This file type is not allowed'));
      }

      req.file = {
        buffer: req.file.buffer,
        mime: detected.mime,
        ext: detected.ext,
        size: req.file.size,
        originalName: String(req.file.originalname ?? '').slice(0, 200),
      };
      next();
    });
  }, { upload: { kind, field, required, maxMB: rules.maxBytes / MB, types: rules.types } });
}
