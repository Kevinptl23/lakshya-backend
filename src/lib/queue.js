import { Queue, Worker } from 'bullmq';
import env from '../config/env.js';
import logger from '../core/logger.js';

/**
 * Background jobs (emails, PDFs, imports, reminders, backups).
 *
 *   defineJob('email.send', async (data) => { ... }, { attempts: 5 })   // once, in src/jobs/
 *   await enqueue('email.send', { logId }, { jobId: 'email:123', delayMs: 60000 })
 *
 * - With REDIS_URL (required in production): jobs go to BullMQ/Redis and are run by the
 *   worker process (`npm run worker`). They survive restarts and are retried.
 * - Without REDIS_URL (development / tests): jobs run inside the API process, just after the
 *   request. Delayed jobs are lost if the process restarts, which is fine for development.
 *
 * Every job should be safe to run twice (retries happen): check state before acting.
 */

const definitions = new Map(); // name → { handler, attempts }
const queues = new Map(); // name → BullMQ Queue
const useRedis = Boolean(env.REDIS_URL);
const connection = () => ({ url: env.REDIS_URL, maxRetriesPerRequest: null });
// BullMQ does not allow ":" in custom job ids.
const cleanId = (jobId) => (jobId === undefined ? undefined : String(jobId).replace(/:/g, '_'));

export function defineJob(name, handler, { attempts = 3 } = {}) {
  definitions.set(name, { handler, attempts });
}

function queueFor(name) {
  if (!queues.has(name)) {
    queues.set(
      name,
      new Queue(name, {
        connection: connection(),
        defaultJobOptions: {
          removeOnComplete: { age: 24 * 3600, count: 1000 },
          removeOnFail: { age: 7 * 24 * 3600 },
          backoff: { type: 'exponential', delay: 10_000 },
        },
      }),
    );
  }
  return queues.get(name);
}

// ── In-process runner (no Redis) ────────────────────────────────────────────
const inline = { timers: new Map(), running: new Set() };

async function runInline(name, data, attempt = 1) {
  const def = definitions.get(name);
  if (!def) return logger.error({ name }, 'No handler registered for job');
  try {
    await def.handler(data, { attempt });
  } catch (err) {
    if (attempt < def.attempts) {
      const wait = env.isTest ? 0 : 2 ** attempt * 1000;
      await new Promise((r) => setTimeout(r, wait).unref?.());
      return runInline(name, data, attempt + 1);
    }
    logger.error({ err, name }, 'Background job failed');
  }
}

function scheduleInline(name, data, { delayMs = 0, jobId } = {}) {
  if (jobId && inline.timers.has(jobId)) return; // same job id = run once
  const start = () => {
    if (jobId) inline.timers.delete(jobId);
    const p = runInline(name, data).finally(() => inline.running.delete(p));
    inline.running.add(p);
  };
  if (delayMs > 0) {
    const timer = setTimeout(start, delayMs);
    timer.unref?.();
    if (jobId) inline.timers.set(jobId, timer);
  } else {
    // Start after the current request finished its own database writes.
    const p = new Promise((resolve) => setImmediate(resolve)).then(start);
    inline.running.add(p);
    p.finally(() => inline.running.delete(p));
  }
}

// ── Public API ──────────────────────────────────────────────────────────────
export async function enqueue(name, data = {}, { delayMs, jobId: rawId } = {}) {
  const jobId = cleanId(rawId);
  if (!definitions.has(name)) throw new Error(`Unknown job "${name}"`);
  if (!useRedis) return scheduleInline(name, data, { delayMs, jobId });
  const { attempts } = definitions.get(name);
  await queueFor(name).add(name, data, { jobId, delay: delayMs, attempts });
}

/** Remove a waiting/delayed job (e.g. a reminder for a cancelled appointment). */
export async function cancelJob(name, rawId) {
  const jobId = cleanId(rawId);
  if (!useRedis) {
    clearTimeout(inline.timers.get(jobId));
    inline.timers.delete(jobId);
    return;
  }
  const job = await queueFor(name).getJob(jobId);
  if (job && (await job.isDelayed())) await job.remove();
}

/** Repeating job (cron syntax, server time). Only with Redis; started by the worker. */
export async function scheduleRepeating(name, cron, data = {}) {
  if (!useRedis) return;
  await queueFor(name).upsertJobScheduler(`repeat:${name}`, { pattern: cron }, { name, data });
}

/** Start BullMQ workers for every defined job (worker process). */
export function startWorkers({ concurrency = 5 } = {}) {
  if (!useRedis) throw new Error('REDIS_URL is required to run the worker');
  return [...definitions.entries()].map(([name, { handler }]) => {
    const worker = new Worker(name, (job) => handler(job.data, { attempt: job.attemptsMade + 1 }), {
      connection: connection(),
      concurrency,
    });
    worker.on('failed', (job, err) => logger.error({ err, name, jobId: job?.id, attempt: job?.attemptsMade }, 'Job failed'));
    return worker;
  });
}

/** Waiting / failed counts per queue, for the admin system page. */
export async function queueStats() {
  if (!useRedis) return { mode: 'in-process', queues: [] };
  const list = await Promise.all(
    [...definitions.keys()].map(async (name) => ({
      name,
      ...(await queueFor(name).getJobCounts('waiting', 'active', 'delayed', 'failed', 'completed')),
    })),
  );
  return { mode: 'redis', queues: list };
}

export async function closeQueues() {
  await Promise.allSettled([...queues.values()].map((q) => q.close()));
  queues.clear();
}

/** Tests: wait until every in-process job (and the jobs they started) has finished. */
export async function drainJobs() {
  while (inline.running.size) await Promise.allSettled([...inline.running]);
}

/** Tests: drop delayed jobs. */
export function clearDelayedJobs() {
  for (const t of inline.timers.values()) clearTimeout(t);
  inline.timers.clear();
}
