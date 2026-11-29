import env from './config/env.js';
import app from './app.js';
import logger from './core/logger.js';
import { connectDB, disconnectDB } from './config/db.js';
import { disconnectRedis } from './config/redis.js';
import { closeQueues } from './lib/queue.js';

async function start() {
  await connectDB();

  const server = app.listen(env.PORT, () => logger.info(`API running on http://localhost:${env.PORT}`));

  // Graceful shutdown: stop taking new requests, finish current ones, then close connections.
  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`${signal} received, shutting down...`);

    const force = setTimeout(() => {
      logger.error('Forced shutdown after timeout');
      process.exit(1);
    }, 15000);
    force.unref();

    server.close(async () => {
      await closeQueues();
      await Promise.allSettled([disconnectDB(), disconnectRedis()]);
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

process.on('unhandledRejection', (err) => logger.error({ err }, 'Unhandled promise rejection'));
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception');
  process.exit(1);
});

start().catch((err) => {
  logger.fatal({ err }, 'Failed to start server');
  process.exit(1);
});
