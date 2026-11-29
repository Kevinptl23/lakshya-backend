// Background worker: runs emails, PDFs, imports, reminders and backups from the Redis queue.
// Start it next to the API in production:  npm run worker
import env from './config/env.js';
import logger from './core/logger.js';
import { connectDB, disconnectDB } from './config/db.js';
import { disconnectRedis } from './config/redis.js';
import { startWorkers, scheduleRepeating, closeQueues } from './lib/queue.js';
import './jobs/index.js';

async function start() {
  if (!env.REDIS_URL) {
    logger.fatal('REDIS_URL is not set. Without Redis, jobs run inside the API process and no worker is needed.');
    process.exit(1);
  }
  await connectDB();
  const workers = startWorkers();

  // Repeating jobs (server time)
  await scheduleRepeating('system.backup', '30 1 * * *'); // every night at 01:30
  await scheduleRepeating('system.cleanup', '15 3 * * *'); // every night at 03:15

  logger.info(`Worker started (${workers.length} job types)`);

  let stopping = false;
  const shutdown = async (signal) => {
    if (stopping) return;
    stopping = true;
    logger.info(`${signal} received, finishing current jobs...`);
    await Promise.allSettled(workers.map((w) => w.close()));
    await closeQueues();
    await Promise.allSettled([disconnectDB(), disconnectRedis()]);
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

process.on('unhandledRejection', (err) => logger.error({ err }, 'Unhandled promise rejection'));

start().catch((err) => {
  logger.fatal({ err }, 'Worker failed to start');
  process.exit(1);
});
