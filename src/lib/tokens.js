import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import env from '../config/env.js';

const ISSUER = 'lakshya-api';

/**
 * Short-lived access token (sent as "Authorization: Bearer ...").
 * Claims: sub = user id, typ = staff | student | alumni | visitor, rid = role id (staff), sid = session family id.
 * Visitor tokens (sub = verified email) have no session and expire quickly.
 */
export function signAccessToken({ sub, typ, rid, sid, expiresIn = env.JWT_ACCESS_TTL }) {
  return jwt.sign({ typ, rid, sid }, env.JWT_ACCESS_SECRET, {
    subject: String(sub),
    expiresIn,
    issuer: ISSUER,
    algorithm: 'HS256',
  });
}

export function verifyAccessToken(token) {
  return jwt.verify(token, env.JWT_ACCESS_SECRET, { issuer: ISSUER, algorithms: ['HS256'] });
}

/** Seconds until the access token expires (for the frontend). */
export const accessTokenExpiresIn = (token) => jwt.decode(token).exp - Math.floor(Date.now() / 1000);

/** Long random refresh token (sent in an httpOnly cookie). Only its hash is stored. */
export const generateRefreshToken = () => crypto.randomBytes(48).toString('base64url');

export const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
