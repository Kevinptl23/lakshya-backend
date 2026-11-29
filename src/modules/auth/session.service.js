import crypto from 'node:crypto';
import env from '../../config/env.js';
import logger from '../../core/logger.js';
import { unauthorized, locked } from '../../core/errors.js';
import { StaffUser, Student, Alumni, LoginSession, LoginLog } from '../../models/index.js';
import { verifyPassword } from '../../lib/password.js';
import { signAccessToken, accessTokenExpiresIn, generateRefreshToken, hashToken } from '../../lib/tokens.js';
import { forgetSessions } from '../../core/middlewares/authenticate.js';

/**
 * If an old refresh token is used again within this window we just reject it
 * (two browser tabs refreshing at the same moment). After it, we treat it as theft
 * and log out every device in that session family.
 */
export const REFRESH_REUSE_GRACE_MS = 10 * 1000;

const HOUR_MS = 60 * 60 * 1000;

// ── How each kind of user is loaded when a session is refreshed ─────────────
const principalLoaders = {
  staff: {
    refreshTtlHours: () => env.REFRESH_TTL_HOURS_STAFF,
    async loadActive(id) {
      const user = await StaffUser.findById(id).select('roleId status').lean();
      if (!user || user.status !== 'active') return null;
      return { id: user._id, roleId: user.roleId };
    },
  },
  student: {
    refreshTtlHours: () => env.REFRESH_TTL_HOURS_USER,
    async loadActive(id) {
      // Students who left can still log in to download their results and leaving certificate.
      const student = await Student.findById(id).select('_id').lean();
      return student ? { id: student._id } : null;
    },
  },
  alumni: {
    refreshTtlHours: () => env.REFRESH_TTL_HOURS_USER,
    async loadActive(id) {
      const alumni = await Alumni.findById(id).select('status').lean();
      return alumni?.status === 'approved' ? { id: alumni._id } : null;
    },
  },
};

export async function writeLoginLog(entry) {
  try {
    await LoginLog.create(entry);
  } catch (err) {
    logger.error({ err }, 'Could not write login log');
  }
}

/** Create a new session + tokens. Pass familyId when rotating an existing session. */
export async function createSession(principal, type, ctx, familyId = crypto.randomUUID()) {
  const refreshToken = generateRefreshToken();
  const expiresAt = new Date(Date.now() + principalLoaders[type].refreshTtlHours() * HOUR_MS);

  await LoginSession.create({
    principalId: principal.id,
    principalType: type,
    refreshTokenHash: hashToken(refreshToken),
    familyId,
    userAgent: ctx.userAgent,
    ip: ctx.ip,
    expiresAt,
  });

  const accessToken = signAccessToken({ sub: principal.id, typ: type, rid: principal.roleId, sid: familyId });
  return { accessToken, expiresIn: accessTokenExpiresIn(accessToken), refreshToken, refreshExpiresAt: expiresAt };
}

/**
 * Check a password and apply the lockout rules (N wrong tries → locked for M minutes).
 * Works for staff (fields at the top level) and students / alumni (fields inside `auth`).
 * Throws on failure (after writing the login log). `account` must include the password hash.
 */
export async function verifyPasswordWithLockout({ Model, account, password, nested, log, invalidMessage }) {
  const path = (field) => (nested ? `auth.${field}` : field);
  const read = (field) => (nested ? account.auth?.[field] : account[field]);
  const now = new Date();

  const lockedUntil = read('lockedUntil');
  if (lockedUntil && lockedUntil > now) {
    await writeLoginLog({ ...log, success: false, reason: 'ACCOUNT_LOCKED' });
    const minutes = Math.ceil((lockedUntil - now) / 60000);
    throw locked(`Too many failed attempts. Try again in ${minutes} minute(s).`);
  }

  if (!(await verifyPassword(read('passwordHash'), password))) {
    await registerFailedAttempt(Model, account._id, nested);
    await writeLoginLog({ ...log, success: false, reason: 'INVALID_PASSWORD' });
    throw unauthorized(invalidMessage, 'INVALID_CREDENTIALS');
  }

  await Model.updateOne(
    { _id: account._id },
    { $set: { [path('failedAttempts')]: 0, [path('lockedUntil')]: null, [path('lastLoginAt')]: now } },
  );
}

/** Count a failed attempt; lock the account when the limit is reached. */
export async function registerFailedAttempt(Model, id, nested) {
  const field = nested ? 'auth.failedAttempts' : 'failedAttempts';
  const updated = await Model.findOneAndUpdate({ _id: id }, { $inc: { [field]: 1 } }, { new: true })
    .select(`+${field}`)
    .lean();
  const count = nested ? updated?.auth?.failedAttempts : updated?.failedAttempts;
  if (count >= env.LOGIN_MAX_ATTEMPTS) {
    const lockField = nested ? 'auth.lockedUntil' : 'lockedUntil';
    await Model.updateOne(
      { _id: id },
      { $set: { [lockField]: new Date(Date.now() + env.LOGIN_LOCK_MINUTES * 60000), [field]: 0 } },
    );
  }
}

/** Revoke every active token of one or more session families and forget them in the auth cache. */
async function revokeFamilies(familyIds, now = new Date()) {
  const ids = [...new Set(familyIds.map(String))];
  if (!ids.length) return 0;
  const { modifiedCount } = await LoginSession.updateMany({ familyId: { $in: ids }, revokedAt: null }, { $set: { revokedAt: now } });
  forgetSessions(ids);
  return modifiedCount;
}

// ── Refresh (rotate) ────────────────────────────────────────────────────────
export async function refreshSession(rawToken, ctx) {
  if (!rawToken) throw unauthorized('Please log in', 'NO_REFRESH_TOKEN');

  const now = new Date();
  const session = await LoginSession.findOne({ refreshTokenHash: hashToken(rawToken) });

  if (!session || session.expiresAt <= now) throw unauthorized('Session expired, please log in again', 'SESSION_EXPIRED');

  if (session.revokedAt) {
    const reusedAfterGrace = now - session.revokedAt > REFRESH_REUSE_GRACE_MS;
    if (reusedAfterGrace) {
      await revokeFamilies([session.familyId], now);
      logger.warn({ principalId: session.principalId, familyId: session.familyId }, 'Refresh token reuse detected');
    }
    throw unauthorized('Session expired, please log in again', 'SESSION_REVOKED');
  }

  const loader = principalLoaders[session.principalType];
  const principal = loader && (await loader.loadActive(session.principalId));
  if (!principal) {
    await revokeFamilies([session.familyId], now);
    throw unauthorized('Your account is not active', 'ACCOUNT_DISABLED');
  }

  // Revoke the old token. The revokedAt:null filter makes this safe if two requests race.
  const { modifiedCount } = await LoginSession.updateOne(
    { _id: session._id, revokedAt: null },
    { $set: { revokedAt: now, lastUsedAt: now } },
  );
  if (modifiedCount === 0) throw unauthorized('Session expired, please log in again', 'SESSION_REVOKED');

  return createSession(principal, session.principalType, ctx, session.familyId);
}

// ── Logout ──────────────────────────────────────────────────────────────────
export async function logout(rawToken) {
  if (!rawToken) return;
  const session = await LoginSession.findOne({ refreshTokenHash: hashToken(rawToken) }).select('familyId').lean();
  if (!session) return;
  await revokeFamilies([session.familyId]);
}

/** End every active session of a user (optionally keeping the current one). Returns the count. */
export async function revokeSessions({ id, type }, { exceptFamilyId } = {}) {
  const filter = { principalId: id, principalType: type, revokedAt: null };
  if (exceptFamilyId) filter.familyId = { $ne: exceptFamilyId };
  return revokeFamilies(await LoginSession.distinct('familyId', filter));
}

export async function logoutAll(principal) {
  return { sessionsEnded: await revokeSessions(principal) };
}
