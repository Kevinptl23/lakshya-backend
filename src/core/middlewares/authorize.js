import Role from '../../models/auth/role.model.js';
import { hasPermission } from '../permissions.js';
import { forbidden, unauthorized } from '../errors.js';
import { describe } from '../routeDoc.js';

// Role → permissions cache, so we don't hit the database on every request.
const CACHE_TTL_MS = 60 * 1000;
const cache = new Map();

export async function getRolePermissions(roleId) {
  const key = String(roleId);
  const hit = cache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.permissions;

  const role = await Role.findById(roleId).select('permissions').lean();
  const permissions = role?.permissions ?? [];
  cache.set(key, { permissions, expiresAt: Date.now() + CACHE_TTL_MS });
  return permissions;
}

/** Call after a role's permissions change. */
export const clearRoleCache = (roleId) => (roleId ? cache.delete(String(roleId)) : cache.clear());

/**
 * Staff permission check. Use after authenticate('staff').
 *   router.post('/publish', authenticate('staff'), authorize('results:publish'), controller)
 */
export default function authorize(...required) {
  return describe(async (req, _res, next) => {
    if (!req.auth) return next(unauthorized());
    if (req.auth.type !== 'staff' || !req.auth.roleId) return next(forbidden());

    const granted = await getRolePermissions(req.auth.roleId);
    const allowed = required.every((p) => hasPermission(granted, p));
    if (!allowed) return next(forbidden());

    req.auth.permissions = granted;
    next();
  }, { permissions: required, mode: 'all' });
}

/** Passes when the staff member has at least ONE of the permissions (e.g. any content editor may upload). */
export function authorizeAny(...anyOf) {
  return describe(async (req, _res, next) => {
    if (!req.auth) return next(unauthorized());
    if (req.auth.type !== 'staff' || !req.auth.roleId) return next(forbidden());
    const granted = await getRolePermissions(req.auth.roleId);
    if (!anyOf.some((p) => hasPermission(granted, p))) return next(forbidden());
    req.auth.permissions = granted;
    next();
  }, { permissions: anyOf, mode: 'any' });
}
