import crypto from 'node:crypto';
import env from '../config/env.js';

/**
 * Tamper-proof tokens for links we send out (file downloads, unsubscribe links)
 * and HMAC hashes for short codes (OTPs).
 *
 * Each purpose gets its own key derived from JWT_ACCESS_SECRET, so a token made for one
 * purpose can never be used for another, and no extra secret has to be configured.
 */
const keys = new Map();
function keyFor(purpose) {
  if (!keys.has(purpose)) {
    keys.set(purpose, Buffer.from(crypto.hkdfSync('sha256', env.JWT_ACCESS_SECRET, 'lakshya', purpose, 32)));
  }
  return keys.get(purpose);
}

const mac = (purpose, text) => crypto.createHmac('sha256', keyFor(purpose)).update(text).digest('base64url');

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** sign('unsubscribe', { e: 'a@b.com' }) → "<payload>.<signature>". ttlSeconds is optional. */
export function sign(purpose, payload, ttlSeconds) {
  const body = { ...payload };
  if (ttlSeconds) body.exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const encoded = Buffer.from(JSON.stringify(body)).toString('base64url');
  return `${encoded}.${mac(purpose, encoded)}`;
}

/** Returns the payload, or null when the token is fake, changed or expired. */
export function verify(purpose, token) {
  if (typeof token !== 'string' || token.length > 2000) return null;
  const [encoded, signature] = token.split('.');
  if (!encoded || !signature || !safeEqual(signature, mac(purpose, encoded))) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Keyed hash for low-entropy secrets (6-digit OTPs): useless to an attacker who steals the database. */
export const hmacHash = (purpose, value) => mac(purpose, String(value));

export const hashesEqual = safeEqual;

/** Long random token for links (password reset, setup, challenges). */
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

/** 6-digit numeric code. */
export const randomCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
