import Redis from 'ioredis';
import env from './env.js';
import logger from '../core/logger.js';

// Redis is optional for now. When REDIS_URL is not set, features fall back to memory.
let client = null;

export function getRedis() {
  if (!env.REDIS_URL) return null;
  if (!client) {
    client = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 3, enableOfflineQueue: false });
    client.on('error', (err) => logger.error({ err }, 'Redis error'));
    client.on('ready', () => logger.info('Redis connected'));
  }
  return client;
}

export async function disconnectRedis() {
  if (client) {
    await client.quit();
    client = null;
  }
}
