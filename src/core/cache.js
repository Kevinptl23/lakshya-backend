import { getRedis } from '../config/redis.js';
import logger from './logger.js';

/**
 * Small read-through cache for public website data.
 *   const home = await cached('cms', 'home', 60, () => buildHome())
 *   await invalidate('cms')   // after any CMS change: every "cms" entry is refreshed
 *
 * Invalidation works by bumping a version number per tag, so old entries are simply
 * never read again and expire on their own. Uses Redis when configured, otherwise memory.
 */
const MAX_MEMORY_ENTRIES = 1000;
const memory = new Map(); // key → { value, expiresAt }
const memoryVersions = new Map(); // tag → number

async function tagVersion(tag) {
  const redis = getRedis();
  if (redis) return (await redis.get(`cachever:${tag}`)) ?? '0';
  return String(memoryVersions.get(tag) ?? 0);
}

export async function cached(tag, key, ttlSeconds, compute) {
  const redis = getRedis();
  let fullKey;

  // 1. Read. A cache problem must never break the website: fall back to the database.
  try {
    fullKey = `cache:${tag}:${await tagVersion(tag)}:${key}`;
    if (redis) {
      const hit = await redis.get(fullKey);
      if (hit !== null) return JSON.parse(hit);
    } else {
      const hit = memory.get(fullKey);
      if (hit && hit.expiresAt > Date.now()) return hit.value;
    }
  } catch (err) {
    logger.warn({ err, tag, key }, 'Cache unavailable');
    return compute();
  }

  // 2. Compute (errors such as "not found" go to the caller and are not cached).
  const value = await compute();

  // 3. Store (JSON round-trip so memory and Redis return the same shapes).
  try {
    const json = JSON.stringify(value);
    if (redis) await redis.set(fullKey, json, 'EX', ttlSeconds);
    else {
      if (memory.size >= MAX_MEMORY_ENTRIES) memory.delete(memory.keys().next().value);
      memory.set(fullKey, { value: JSON.parse(json), expiresAt: Date.now() + ttlSeconds * 1000 });
    }
  } catch (err) {
    logger.warn({ err, tag, key }, 'Could not store in cache');
  }
  return value;
}

export async function invalidate(...tags) {
  const redis = getRedis();
  for (const tag of tags) {
    try {
      if (redis) await redis.incr(`cachever:${tag}`);
      else memoryVersions.set(tag, (memoryVersions.get(tag) ?? 0) + 1);
    } catch (err) {
      logger.warn({ err, tag }, 'Could not invalidate cache');
    }
  }
}

/** Tests: start from an empty cache. */
export function clearMemoryCache() {
  memory.clear();
  memoryVersions.clear();
}
