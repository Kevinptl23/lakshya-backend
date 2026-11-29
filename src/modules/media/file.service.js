import sharp from 'sharp';
import logger from '../../core/logger.js';
import { badRequest } from '../../core/errors.js';
import { UploadedFile } from '../../models/index.js';
import { enqueue } from '../../lib/queue.js';
import storage from '../../lib/storage.js';

/**
 * Saving files and turning file ids into URLs.
 *   const file = await saveUploadedFile(req.file, { visibility: 'public', folder: 'gallery', uploadedBy })
 *   const urls = await fileUrlMap([post.coverImage, ...])  → Map(id → { id, url, thumbUrl, ... })
 */
const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_SIDE = 2560;
const VARIANTS = { thumb: 400, medium: 1200 };

/**
 * Images are re-encoded: this removes hidden metadata (phone photos contain the GPS location),
 * fixes rotation and limits very large photos. Other files are stored as uploaded.
 */
async function prepareImage(buffer) {
  const image = sharp(buffer, { failOn: 'error' }).rotate().resize({
    width: MAX_IMAGE_SIDE,
    height: MAX_IMAGE_SIDE,
    fit: 'inside',
    withoutEnlargement: true,
  });
  const { data, info } = await image.toBuffer({ resolveWithObject: true });
  return { buffer: data, width: info.width, height: info.height, size: info.size };
}

export async function saveUploadedFile(file, { visibility, folder, owner, uploadedBy }) {
  let { buffer, size } = file;
  let width;
  let height;
  if (IMAGE_MIMES.has(file.mime)) ({ buffer, width, height, size } = await prepareImage(buffer));

  const key = await storage.put(buffer, { visibility, folder, ext: file.ext, contentType: file.mime });
  const doc = await UploadedFile.create({
    key,
    visibility,
    mime: file.mime,
    size,
    originalName: file.originalName,
    width,
    height,
    ownerType: owner?.type,
    ownerId: owner?.id,
    uploadedBy: uploadedBy?.id,
    uploadedByType: uploadedBy?.type,
  });

  if (visibility === 'public' && IMAGE_MIMES.has(file.mime)) {
    await enqueue('file.variants', { fileId: String(doc._id) }, { jobId: `variants:${doc._id}` });
  }
  return doc;
}

/** Save a generated file (PDF, Excel, backup) that did not come from an upload. */
export async function saveGeneratedFile(buffer, { visibility = 'private', folder, ext, mime, originalName, owner }) {
  const key = await storage.put(buffer, { visibility, folder, ext, contentType: mime });
  return UploadedFile.create({
    key,
    visibility,
    mime,
    size: buffer.length,
    originalName,
    ownerType: owner?.type,
    ownerId: owner?.id,
    uploadedByType: 'system',
  });
}

/** Job "file.variants": small and medium WebP copies for fast website pages. */
export async function createImageVariants({ fileId }) {
  const file = await UploadedFile.findById(fileId);
  if (!file || file.variants?.thumb) return;
  const original = await storage.get(file.key);
  const variants = {};
  for (const [name, width] of Object.entries(VARIANTS)) {
    if (file.width && file.width <= width && name !== 'thumb') continue; // no upscaling
    const buffer = await sharp(original).resize({ width, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
    variants[name] = await storage.put(buffer, { visibility: 'public', folder: 'variants', ext: 'webp', contentType: 'image/webp' });
  }
  file.variants = variants;
  await file.save();
}

/** Public URL info for a file document (public files only). */
export function publicFileDTO(file) {
  if (!file || file.visibility !== 'public') return null;
  const url = storage.publicUrl(file.key);
  return {
    id: file._id,
    url,
    thumbUrl: file.variants?.thumb ? storage.publicUrl(file.variants.thumb) : url,
    mediumUrl: file.variants?.medium ? storage.publicUrl(file.variants.medium) : url,
    mime: file.mime,
    width: file.width ?? null,
    height: file.height ?? null,
    name: file.originalName ?? null,
    size: file.size,
  };
}

/** Load many files at once: Map(id string → public DTO). Ids may repeat or be empty. */
export async function fileUrlMap(ids) {
  const unique = [...new Set(ids.filter(Boolean).map(String))];
  if (!unique.length) return new Map();
  const files = await UploadedFile.find({ _id: { $in: unique } }).lean();
  return new Map(files.map((f) => [String(f._id), publicFileDTO(f)]));
}

/** Check that ids point to existing PUBLIC files (before saving them in website content). */
export async function assertPublicFiles(ids) {
  const unique = [...new Set(ids.filter(Boolean).map(String))];
  if (!unique.length) return;
  const count = await UploadedFile.countDocuments({ _id: { $in: unique }, visibility: 'public' });
  if (count !== unique.length) throw badRequest('One of the selected files does not exist or is not public', 'FILE_NOT_FOUND');
}

/** Short-lived link to a private file (call only after checking permissions). */
export async function privateFileUrl(fileOrKey, downloadName) {
  const key = typeof fileOrKey === 'string' ? fileOrKey : fileOrKey.key;
  return { url: await storage.signedUrl(key, { ttlSeconds: 300, downloadName }), expiresIn: 300 };
}

export async function removeStoredFile(file) {
  try {
    await Promise.all([file.key, file.variants?.thumb, file.variants?.medium].filter(Boolean).map((k) => storage.remove(k)));
  } catch (err) {
    logger.warn({ err, key: file.key }, 'Could not remove stored file');
  }
}
