import { RateLimiterMemory, RateLimiterRedis } from 'rate-limiter-flexible';
import { getRedis } from '../../config/redis.js';
import { tooManyRequests } from '../errors.js';
import { describe } from '../routeDoc.js';

// Every limiter registers a reset function (used by tests).
const resetters = new Set();
export const resetRateLimits = () => resetters.forEach((reset) => reset());

/**
 * Rate limit middleware.
 *   rateLimit({ name: 'login', points: 10, duration: 15 * 60, key: (req) => `${req.ip}:${req.body.email}` })
 * Uses Redis when REDIS_URL is set (shared by all API instances), otherwise memory.
 */
export default function rateLimit({ name, points, duration, key = (req) => req.ip }) {
  let limiter;
  const getLimiter = () => {
    if (!limiter) {
      const redis = getRedis();
      const opts = { keyPrefix: `rl:${name}`, points, duration };
      limiter = redis
        ? new RateLimiterRedis({ ...opts, storeClient: redis, insuranceLimiter: new RateLimiterMemory(opts) })
        : new RateLimiterMemory(opts);
    }
    return limiter;
  };

  resetters.add(() => {
    limiter = undefined;
  });

  return describe(
    async (req, res, next) => {
      try {
        const result = await getLimiter().consume(String(key(req)));
        res.set('RateLimit-Remaining', String(result.remainingPoints));
        next();
      } catch (err) {
        if (err instanceof Error) return next(err); // store error, not a limit hit
        const retryAfter = Math.ceil(err.msBeforeNext / 1000);
        res.set('Retry-After', String(retryAfter));
        next(tooManyRequests(undefined, retryAfter));
      }
    },
    { rateLimit: { name, points, duration } },
  );
}
