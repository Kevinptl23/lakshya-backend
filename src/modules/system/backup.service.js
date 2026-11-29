import zlib from 'node:zlib';
import { promisify } from 'node:util';
import mongoose from 'mongoose';
import env from '../../config/env.js';
import logger from '../../core/logger.js';
import { audit } from '../../core/audit.js';
import { notFound } from '../../core/errors.js';
import { ImportJob, UploadedFile, models } from '../../models/index.js';
import { enqueue } from '../../lib/queue.js';
import storage from '../../lib/storage.js';
import { saveGeneratedFile, privateFileUrl, removeStoredFile } from '../media/file.service.js';

/**
 * Database backups that need no extra tools (no mongodump):
 * every collection is written as one line per document (Extended JSON keeps ObjectIds and dates),
 * gzipped, and stored as a PRIVATE file. Restore with:  npm run backup:restore -- <file> --yes
 *
 * Nightly at 01:30 when the worker runs, or on demand from the admin panel.
 * Backups contain personal data and password hashes: they are only downloadable by Super Admins.
 * Files you upload (photos, PDFs) live in storage, not in the database; back up the storage
 * folder / bucket separately (most S3 / R2 providers offer versioning or replication).
 */
const { EJSON } = mongoose.mongo.BSON;
const gzip = promisify(zlib.gzip);
const SKIP = new Set(['VerificationCode']); // short-lived one-time codes
const DAY = 86400000;

export async function createBackup({ reason = 'scheduled' } = {}) {
  const started = Date.now();
  const lines = [];
  const counts = {};
  for (const [name, Model] of Object.entries(models)) {
    if (SKIP.has(name)) continue;
    counts[name] = 0;
    for await (const doc of Model.collection.find({}, { batchSize: 500 })) {
      lines.push(EJSON.stringify({ c: Model.collection.collectionName, d: doc }, { relaxed: false }));
      counts[name] += 1;
    }
  }
  const header = JSON.stringify({ format: 'lakshya-backup-v1', createdAt: new Date().toISOString(), reason, counts });
  const buffer = await gzip(Buffer.from(`${header}\n${lines.join('\n')}\n`));
  const name = `backup-${new Date().toISOString().replace(/[:.]/g, '-')}.ndjson.gz`;

  const file = await saveGeneratedFile(buffer, { folder: 'backups', ext: 'gz', mime: 'application/gzip', originalName: name, owner: { type: 'Backup' } });
  logger.info({ name, size: buffer.length, ms: Date.now() - started }, 'Backup created');
  await deleteOldBackups();
  return file;
}

async function deleteOldBackups() {
  const old = await UploadedFile.find({ ownerType: 'Backup', createdAt: { $lt: new Date(Date.now() - env.BACKUP_RETENTION_DAYS * DAY) } });
  for (const file of old) {
    await removeStoredFile(file);
    await file.deleteOne();
  }
}

export async function startBackup(ctx) {
  await enqueue('system.backup', { reason: 'manual' }, { jobId: `backup:${Date.now()}` });
  await audit(ctx, { action: 'system.backup_requested', entity: 'System' });
  return { message: 'Backup started. It appears in the list when it is ready.' };
}

export async function listBackups() {
  const files = await UploadedFile.find({ ownerType: 'Backup' }).sort({ createdAt: -1 }).lean();
  return files.map((f) => ({ id: f._id, name: f.originalName, size: f.size, createdAt: f.createdAt }));
}

export async function backupDownload(id, ctx) {
  const file = await UploadedFile.findOne({ _id: id, ownerType: 'Backup' }).lean();
  if (!file) throw notFound('Backup not found');
  await audit(ctx, { action: 'system.backup_download', entity: 'UploadedFile', entityId: file._id });
  return privateFileUrl(file, file.originalName);
}

/**
 * Job "system.cleanup" (nightly):
 * - files deleted from the media library more than 30 days ago are removed from storage
 * - uploaded import spreadsheets and error reports older than 30 days are removed
 */
export async function cleanup() {
  const cutoff = new Date(Date.now() - 30 * DAY);
  let files = 0;
  for await (const file of UploadedFile.find({ deletedAt: { $ne: null, $lt: cutoff } }).cursor()) {
    await removeStoredFile(file);
    await UploadedFile.deleteOne({ _id: file._id });
    files += 1;
  }
  let imports = 0;
  for await (const job of ImportJob.find({ createdAt: { $lt: cutoff }, fileKey: { $ne: 'removed' } }).cursor()) {
    await Promise.all([job.fileKey, job.errorReportKey].filter(Boolean).map((k) => storage.remove(k).catch(() => {})));
    await ImportJob.updateOne({ _id: job._id }, { $set: { fileKey: 'removed' }, $unset: { errorReportKey: 1 } });
    imports += 1;
  }
  logger.info({ files, imports }, 'Cleanup finished');
  return { files, imports };
}
