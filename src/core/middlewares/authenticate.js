import { verifyAccessToken } from '../../lib/tokens.js';
import LoginSession from '../../models/auth/loginSession.model.js';
import { unauthorized, forbidden } from '../errors.js';
import { describe } from '../routeDoc.js';

/**
 * Checks the "Authorization: Bearer <token>" header.
 *   authenticate()                 → any logged-in user
 *   authenticate('staff')          → staff only
 *   authenticate('student', 'alumni')
 * Sets req.auth = { id, type, roleId, sessionId }.
 *
 * Besides the signature, the login session must still be active: logging out everywhere,
 * a password reset or an admin disabling the account ends access within SESSION_CHECK_MS,
 * not only when the 15-minute access token expires.
 */
const SESSION_CHECK_MS = 30 * 1000;
const sessionCache = new Map(); // familyId → { active, checkedAt }

async function isSessionActive(familyId) {
  const hit = sessionCache.get(familyId);
  if (hit && Date.now() - hit.checkedAt < SESSION_CHECK_MS) return hit.active;
  const active = Boolean(await LoginSession.exists({ familyId, revokedAt: null, expiresAt: { $gt: new Date() } }));
  if (sessionCache.size > 10000) sessionCache.clear();
  sessionCache.set(familyId, { active, checkedAt: Date.now() });
  return active;
}

/** Call after revoking sessions so this server notices at once (other servers within 30 s). */
export const forgetSessions = (familyIds) => (familyIds ? familyIds.forEach((id) => sessionCache.delete(id)) : sessionCache.clear());

export default function authenticate(...allowedTypes) {
  return describe(async (req, _res, next) => {
    const header = req.get('authorization') ?? '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) return next(unauthorized());

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch (err) {
      if (err.name === 'TokenExpiredError') return next(unauthorized('Session expired', 'TOKEN_EXPIRED'));
      return next(unauthorized('Invalid token', 'INVALID_TOKEN'));
    }

    if (allowedTypes.length && !allowedTypes.includes(payload.typ)) return next(forbidden());

    // Visitor tokens have no session (they are short-lived and single-purpose).
    if (payload.typ !== 'visitor') {
      if (!payload.sid || !(await isSessionActive(payload.sid))) return next(unauthorized('Session ended, please log in again', 'SESSION_REVOKED'));
    }

    req.auth = { id: payload.sub, type: payload.typ, roleId: payload.rid, sessionId: payload.sid };
    next();
  }, { auth: allowedTypes.length ? allowedTypes : ['any'] });
}
