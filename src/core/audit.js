import AuditLog from '../models/auth/auditLog.model.js';
import logger from './logger.js';

// Fields that must never be copied into the audit log.
const SENSITIVE = new Set(['passwordHash', 'failedAttempts', 'lockedUntil', 'tokenVersion', 'auth', '__v']);

const clean = (doc) => {
  if (!doc) return undefined;
  const plain = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  for (const key of Object.keys(plain)) if (SENSITIVE.has(key)) delete plain[key];
  return plain;
};

/** Build the context services need from a request (who is acting, from where). */
export const actionContext = (req) => ({
  actor: req.auth,
  ip: req.ip,
  requestId: req.id,
  userAgent: req.get('user-agent'),
});

/**
 * Record an admin action. Never throws: a logging failure must not break the request.
 *   await audit(ctx, { action: 'staff.create', entity: 'StaffUser', entityId: user._id, after: user })
 */
export async function audit(ctx, { action, entity, entityId, before, after, meta }) {
  try {
    await AuditLog.create({
      actorId: ctx.actor?.id,
      actorType: ctx.actor?.type ?? 'system',
      action,
      entity,
      entityId,
      diff: { before: clean(before), after: clean(after) },
      meta,
      ip: ctx.ip,
      requestId: ctx.requestId,
    });
  } catch (err) {
    logger.error({ err, action }, 'Could not write audit log');
  }
}
