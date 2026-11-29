import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import env from '../config/env.js';
import { sign, verify } from './signing.js';

/**
 * File storage with one small API, whatever the backend:
 *   const key = await storage.put(buffer, { visibility: 'private', folder: 'results', ext: 'pdf', contentType })
 *   storage.publicUrl(key)                      → permanent URL (public files only)
 *   await storage.signedUrl(key, { ttlSeconds }) → short-lived URL (private files)
 *   await storage.get(key) → Buffer,  await storage.remove(key)
 *
 * Keys look like  public/gallery/<uuid>.webp  or  private/results/<uuid>.pdf
 * Private files are NEVER reachable without a signed URL created after a permission check.
 */

const KEY_PATTERN = /^(public|private)\/[a-z0-9-]+(\/[a-z0-9-]+)*\/[a-z0-9-]+(\.[a-z0-9]{1,8})?$/;
export const isValidKey = (key) => typeof key === 'string' && key.length < 300 && KEY_PATTERN.test(key);

export function newKey({ visibility, folder, ext }) {
  if (!['public', 'private'].includes(visibility)) throw new Error(`Invalid visibility: ${visibility}`);
  const cleanExt = ext ? `.${String(ext).toLowerCase().replace(/[^a-z0-9]/g, '')}` : '';
  return `${visibility}/${folder}/${crypto.randomUUID()}${cleanExt}`;
}

// ── Local folder driver (single server / development) ──────────────────────
const localRoot = path.resolve(env.STORAGE_LOCAL_DIR);

function localPath(key) {
  if (!isValidKey(key)) throw new Error('Invalid storage key');
  const full = path.resolve(localRoot, key);
  if (!full.startsWith(localRoot + path.sep)) throw new Error('Invalid storage key'); // no ../ escapes
  return full;
}

const localDriver = {
  async put(key, buffer) {
    const file = localPath(key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, buffer);
  },
  get: (key) => fs.readFile(localPath(key)),
  stream: (key) => createReadStream(localPath(key)),
  async exists(key) {
    try {
      await fs.access(localPath(key));
      return true;
    } catch {
      return false;
    }
  },
  async remove(key) {
    await fs.rm(localPath(key), { force: true });
  },
  publicUrl: (key) => `${env.API_URL}/files/${key}`,
  // Served by GET /files/private (see routes/files.routes.js), which checks the signature.
  async signedUrl(key, { ttlSeconds, downloadName }) {
    const token = sign('file', { k: key, n: downloadName }, ttlSeconds);
    return `${env.API_URL}/files/private?t=${encodeURIComponent(token)}`;
  },
};

// ── S3 driver (AWS S3, Cloudflare R2, DigitalOcean Spaces, MinIO) ───────────
let s3;
async function s3Client() {
  if (!s3) {
    const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand } = await import(
      '@aws-sdk/client-s3'
    );
    const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner');
    s3 = {
      client: new S3Client({
        region: env.S3_REGION,
        endpoint: env.S3_ENDPOINT,
        forcePathStyle: Boolean(env.S3_ENDPOINT),
        credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
      }),
      PutObjectCommand,
      GetObjectCommand,
      DeleteObjectCommand,
      HeadObjectCommand,
      getSignedUrl,
    };
  }
  return s3;
}

const s3Driver = {
  async put(key, buffer, { contentType }) {
    const { client, PutObjectCommand } = await s3Client();
    await client.send(new PutObjectCommand({ Bucket: env.S3_BUCKET, Key: key, Body: buffer, ContentType: contentType }));
  },
  async get(key) {
    const { client, GetObjectCommand } = await s3Client();
    const res = await client.send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
    return Buffer.from(await res.Body.transformToByteArray());
  },
  async exists(key) {
    const { client, HeadObjectCommand } = await s3Client();
    try {
      await client.send(new HeadObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
      return true;
    } catch {
      return false;
    }
  },
  async remove(key) {
    const { client, DeleteObjectCommand } = await s3Client();
    await client.send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
  },
  publicUrl: (key) =>
    env.S3_PUBLIC_URL
      ? `${env.S3_PUBLIC_URL.replace(/\/$/, '')}/${key}`
      : `https://${env.S3_BUCKET}.s3.${env.S3_REGION}.amazonaws.com/${key}`,
  async signedUrl(key, { ttlSeconds, downloadName }) {
    const { client, GetObjectCommand, getSignedUrl } = await s3Client();
    const disposition = downloadName ? `attachment; filename="${downloadName.replace(/[^\w.-]/g, '_')}"` : undefined;
    return getSignedUrl(
      client,
      new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key, ResponseContentDisposition: disposition }),
      { expiresIn: ttlSeconds },
    );
  },
};

const driver = env.STORAGE_DRIVER === 's3' ? s3Driver : localDriver;

const storage = {
  /** Save a file. Returns its storage key. */
  async put(buffer, { visibility, folder, ext, contentType = 'application/octet-stream', key }) {
    const finalKey = key ?? newKey({ visibility, folder, ext });
    await driver.put(finalKey, buffer, { contentType });
    return finalKey;
  },
  get: (key) => driver.get(key),
  exists: (key) => driver.exists(key),
  remove: (key) => driver.remove(key),
  publicUrl(key) {
    if (!key?.startsWith('public/')) throw new Error('publicUrl() is only for public files');
    return driver.publicUrl(key);
  },
  /** Short-lived download link. Always check permissions before calling this. */
  signedUrl: (key, { ttlSeconds = 300, downloadName } = {}) => driver.signedUrl(key, { ttlSeconds, downloadName }),

  // Local driver only: used by the /files routes
  localStream: (key) => localDriver.stream(key),
  verifyLocalToken: (token) => verify('file', token),
};

export default storage;
