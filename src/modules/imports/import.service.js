import { ImportJob } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { notFound } from '../../core/errors.js';
import logger from '../../core/logger.js';
import { enqueue } from '../../lib/queue.js';
import { readRows, buildWorkbook, safeCell } from '../../lib/excel.js';
import storage from '../../lib/storage.js';
import { privateFileUrl } from '../media/file.service.js';
import { importStudentRows } from '../students/students.import.js';
import { importResultRows } from '../results/results.import.js';

/**
 * Excel imports run in the background:
 *   1. startImport() saves the file privately, creates an ImportJob ("queued") and queues "import.run"
 *   2. runImport() reads the rows and hands them to the importer for that type
 *   3. rows that fail are written to an error report (original values + reason) the admin can download
 *
 * An importer: async ({ rows, context, actorId }) → { inserted, updated, failed: [{ rowNumber, values, error }] }
 */
const IMPORTERS = { students: importStudentRows, results: importResultRows };

export const importJobDTO = (j) => ({
  id: j._id,
  type: j.type,
  originalName: j.originalName ?? null,
  status: j.status,
  stats: j.stats,
  hasErrorReport: Boolean(j.errorReportKey),
  errorMessage: j.errorMessage ?? null,
  startedAt: j.startedAt ?? null,
  finishedAt: j.finishedAt ?? null,
  createdAt: j.createdAt,
});

export async function startImport({ type, file, context = {} }, ctx) {
  const key = await storage.put(file.buffer, {
    visibility: 'private',
    folder: 'imports',
    ext: 'xlsx',
    contentType: file.mime,
  });
  const job = await ImportJob.create({
    type,
    fileKey: key,
    originalName: file.originalName,
    context,
    createdBy: ctx.actor.id,
    updatedBy: ctx.actor.id,
  });
  await enqueue('import.run', { importJobId: String(job._id) }, { jobId: `import:${job._id}` });
  await audit(ctx, { action: `import.${type}`, entity: 'ImportJob', entityId: job._id, meta: { file: file.originalName, context } });
  return importJobDTO(job);
}

/** Job "import.run". Runs once: a job that already started is never processed again. */
export async function runImport({ importJobId }) {
  const job = await ImportJob.findOneAndUpdate(
    { _id: importJobId, status: 'queued' },
    { $set: { status: 'processing', startedAt: new Date() } },
    { new: true },
  );
  if (!job) return;

  try {
    const { rows } = await readRows(await storage.get(job.fileKey));
    job.stats.total = rows.length;
    await job.save();

    const result = await IMPORTERS[job.type]({ rows, context: job.context ?? {}, actorId: job.createdBy });

    if (result.failed.length) job.errorReportKey = await writeErrorReport(result.failed);
    job.stats = {
      total: rows.length,
      processed: rows.length,
      inserted: result.inserted,
      updated: result.updated,
      failed: result.failed.length,
    };
    job.status = 'done';
  } catch (err) {
    logger.error({ err, importJobId }, 'Import failed');
    job.status = 'failed';
    job.errorMessage = err.status ? err.message : 'The file could not be processed. Check the format and try again.';
  }
  job.finishedAt = new Date();
  await job.save();
}

async function writeErrorReport(failed) {
  const headers = [...new Set(failed.flatMap((f) => Object.keys(f.values)))];
  const buffer = await buildWorkbook([
    {
      name: 'Errors',
      columns: [
        { header: 'Row', key: '__row', width: 8 },
        { header: 'Problem', key: '__error', width: 60 },
        ...headers.map((h) => ({ header: h, key: h })),
      ],
      rows: failed.map((f) => ({
        __row: f.rowNumber,
        __error: f.error,
        ...Object.fromEntries(Object.entries(f.values).map(([k, v]) => [k, safeCell(v instanceof Date ? v.toISOString().slice(0, 10) : v)])),
      })),
    },
  ]);
  return storage.put(buffer, { visibility: 'private', folder: 'imports', ext: 'xlsx', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

async function findJob(id, types) {
  const job = await ImportJob.findOne({ _id: id, ...(types ? { type: { $in: types } } : {}) }).lean();
  if (!job) throw notFound('Import not found');
  return job;
}

export const getImportJob = async (id, types) => importJobDTO(await findJob(id, types));

export async function errorReportUrl(id, types) {
  const job = await findJob(id, types);
  if (!job.errorReportKey) throw notFound('This import has no errors', 'NO_ERROR_REPORT');
  return privateFileUrl(job.errorReportKey, `import-errors-${job._id}.xlsx`);
}

export async function listImportJobs({ types, page = 1, limit = 20 }) {
  const rows = await ImportJob.find({ type: { $in: types } }).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean();
  return rows.map(importJobDTO);
}
