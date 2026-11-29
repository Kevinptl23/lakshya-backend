import path from 'node:path';
import { Router } from 'express';
import env from '../config/env.js';
import storage, { isValidKey } from '../lib/storage.js';
import { notFound, forbidden } from '../core/errors.js';

/**
 * Serves files when STORAGE_DRIVER=local (with S3 the browser downloads straight from the bucket).
 *   GET /files/public/...      → public files (website images, circulars)
 *   GET /files/private?t=...   → private files, only with a valid, unexpired signed token
 */
const router = Router();

const MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.csv': 'text/csv',
  '.gz': 'application/gzip',
};

async function send(res, key, { downloadName, cache }) {
  if (!isValidKey(key) || !(await storage.exists(key))) throw notFound('File not found');
  res.set({
    'Content-Type': MIME[path.extname(key)] ?? 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'", // PDFs/images can't run scripts
    'Cache-Control': cache,
    'Cross-Origin-Resource-Policy': 'cross-origin', // the website (another domain) may show these images
  });
  if (downloadName) res.attachment(downloadName.replace(/[^\w.-]/g, '_'));
  storage.localStream(key).pipe(res);
}

router.get('/private', async (req, res) => {
  const payload = storage.verifyLocalToken(req.query.t);
  if (!payload?.k?.startsWith('private/')) throw forbidden('This download link is invalid or has expired', 'LINK_EXPIRED');
  await send(res, payload.k, { downloadName: payload.n, cache: 'private, no-store' });
});

router.get('/public/*rest', async (req, res) => {
  const key = `public/${[].concat(req.params.rest).join('/')}`;
  await send(res, key, { cache: env.isProd ? 'public, max-age=31536000, immutable' : 'no-cache' });
});

export default router;
