import { StaffUser, Role } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { escapeRegex } from '../../core/validators.js';
import { paginationMeta } from '../../core/http.js';
import { getRolePermissions } from '../../core/middlewares/authorize.js';
import { badRequest, conflict, forbidden, notFound, unauthorized } from '../../core/errors.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import { revokeSessions } from '../auth/auth.service.js';

const SAFE_FIELDS = 'name email phone roleId status twoFactorEnabled lastLoginAt lockedUntil deletedAt createdAt updatedAt';

function toDTO(user, rolesById) {
  const role = rolesById.get(String(user.roleId));
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    phone: user.phone ?? null,
    status: user.status,
    role: role ? { id: role._id, name: role.name, label: role.label } : null,
    isLocked: Boolean(user.lockedUntil && user.lockedUntil > new Date()),
    lockedUntil: user.lockedUntil && user.lockedUntil > new Date() ? user.lockedUntil : null,
    twoFactorEnabled: user.twoFactorEnabled,
    lastLoginAt: user.lastLoginAt ?? null,
    deletedAt: user.deletedAt ?? null,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

async function rolesMap(roleIds) {
  const roles = await Role.find({ _id: { $in: roleIds } }).select('name label permissions').lean();
  return new Map(roles.map((r) => [String(r._id), r]));
}

async function loadStaff(id, { withDeleted = false } = {}) {
  const user = await StaffUser.findById(id).select(SAFE_FIELDS).setOptions({ withDeleted });
  if (!user) throw notFound('Staff member not found');
  return user;
}

async function fullAccessRoleIds() {
  return Role.find({ permissions: '*' }).distinct('_id');
}

const isFullAccess = (role) => Boolean(role?.permissions?.includes('*'));

/**
 * Safety rules:
 * - Only a full-access admin may manage another full-access account or give full access.
 * - The last active Super Admin can never be disabled, deleted or downgraded.
 */
async function assertCanManage(ctx, { currentRole, newRole }) {
  if (!isFullAccess(currentRole) && !isFullAccess(newRole)) return;
  const mine = await getRolePermissions(ctx.actor.roleId);
  if (!mine.includes('*')) throw forbidden('Only a Super Admin can manage Super Admin accounts', 'SUPER_ADMIN_ONLY');
}

async function assertNotLastSuperAdmin(userId) {
  const ids = await fullAccessRoleIds();
  const others = await StaffUser.countDocuments({ _id: { $ne: userId }, roleId: { $in: ids }, status: 'active' });
  if (others === 0) throw conflict('At least one active Super Admin is required', 'LAST_SUPER_ADMIN');
}

function assertNotSelf(ctx, id, what) {
  if (String(ctx.actor.id) === String(id)) {
    throw badRequest(`You cannot ${what} your own account`, 'CANNOT_CHANGE_SELF');
  }
}

async function getRoleOrFail(roleId) {
  const role = await Role.findById(roleId).select('name label permissions').lean();
  if (!role) throw badRequest('Selected role does not exist', 'ROLE_NOT_FOUND');
  return role;
}

// ── Admin: list / view ──────────────────────────────────────────────────────
export async function listStaff({ page, limit, q, status, roleId, deleted, sort }) {
  const filter = {};
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: rx }, { email: rx }];
  }
  if (status) filter.status = status;
  if (roleId) filter.roleId = roleId;
  if (deleted) filter.deletedAt = { $ne: null };

  const sortField = sort.replace('-', '');
  const query = StaffUser.find(filter)
    .select(SAFE_FIELDS)
    .sort({ [sortField]: sort.startsWith('-') ? -1 : 1, _id: 1 })
    .skip((page - 1) * limit)
    .limit(limit)
    .lean();

  const [users, total] = await Promise.all([query, StaffUser.countDocuments(filter)]);
  const roles = await rolesMap([...new Set(users.map((u) => String(u.roleId)))]);

  return { items: users.map((u) => toDTO(u, roles)), meta: paginationMeta({ page, limit }, total) };
}

export async function getStaff(id) {
  const user = await loadStaff(id, { withDeleted: true });
  return toDTO(user.toObject(), await rolesMap([user.roleId]));
}

// ── Admin: create / update ──────────────────────────────────────────────────
export async function createStaff({ password, ...data }, ctx) {
  const role = await getRoleOrFail(data.roleId);
  await assertCanManage(ctx, { newRole: role });

  const existing = await StaffUser.findOne({ email: data.email }).setOptions({ withDeleted: true }).select('deletedAt').lean();
  if (existing?.deletedAt) {
    throw conflict('This email belongs to a deleted account. Restore that account instead.', 'EMAIL_BELONGS_TO_DELETED');
  }
  if (existing) throw conflict('A staff account with this email already exists', 'EMAIL_EXISTS');

  const user = await StaffUser.create({
    ...data,
    passwordHash: await hashPassword(password),
    passwordChangedAt: new Date(),
    createdBy: ctx.actor.id,
    updatedBy: ctx.actor.id,
  });

  await audit(ctx, { action: 'staff.create', entity: 'StaffUser', entityId: user._id, after: user });
  return getStaff(user._id);
}

export async function updateStaff(id, data, ctx) {
  const user = await loadStaff(id);
  const currentRole = await Role.findById(user.roleId).select('name permissions').lean();
  const newRole = data.roleId && String(data.roleId) !== String(user.roleId) ? await getRoleOrFail(data.roleId) : null;

  if (newRole || (data.status && data.status !== user.status)) assertNotSelf(ctx, id, 'change the role or status of');
  await assertCanManage(ctx, { currentRole, newRole });

  const losingFullAccess =
    isFullAccess(currentRole) && ((newRole && !isFullAccess(newRole)) || data.status === 'disabled');
  if (losingFullAccess && user.status === 'active') await assertNotLastSuperAdmin(user._id);

  const before = user.toObject();
  user.set({ ...data, phone: data.phone === null ? undefined : (data.phone ?? user.phone), updatedBy: ctx.actor.id });
  await user.save();
  if (data.status === 'disabled') await StaffUser.updateOne({ _id: user._id }, { $inc: { tokenVersion: 1 } });

  // Disabled or moved to another role → log them out everywhere so the change applies now.
  if (data.status === 'disabled' || newRole) await revokeSessions({ id: user._id, type: 'staff' });

  await audit(ctx, { action: 'staff.update', entity: 'StaffUser', entityId: user._id, before, after: user });
  return getStaff(user._id);
}

// ── Admin: password / lock ──────────────────────────────────────────────────
export async function resetStaffPassword(id, { password }, ctx) {
  const user = await loadStaff(id);
  assertNotSelf(ctx, id, 'reset the password of (use change password)');
  await assertCanManage(ctx, { currentRole: await Role.findById(user.roleId).select('permissions').lean() });

  await StaffUser.updateOne(
    { _id: user._id },
    {
      $set: {
        passwordHash: await hashPassword(password),
        passwordChangedAt: new Date(),
        failedAttempts: 0,
        lockedUntil: null,
        updatedBy: ctx.actor.id,
      },
      $inc: { tokenVersion: 1 },
    },
  );
  const sessionsEnded = await revokeSessions({ id: user._id, type: 'staff' });

  await audit(ctx, { action: 'staff.reset_password', entity: 'StaffUser', entityId: user._id, meta: { sessionsEnded } });
  return { message: 'Password reset. The user has been logged out from all devices.', sessionsEnded };
}

export async function unlockStaff(id, ctx) {
  const user = await loadStaff(id);
  await StaffUser.updateOne({ _id: user._id }, { $set: { failedAttempts: 0, lockedUntil: null, updatedBy: ctx.actor.id } });
  await audit(ctx, { action: 'staff.unlock', entity: 'StaffUser', entityId: user._id });
  return getStaff(user._id);
}

// ── Admin: delete / restore ─────────────────────────────────────────────────
export async function deleteStaff(id, ctx) {
  const user = await loadStaff(id);
  assertNotSelf(ctx, id, 'delete');
  const role = await Role.findById(user.roleId).select('permissions').lean();
  await assertCanManage(ctx, { currentRole: role });
  if (isFullAccess(role) && user.status === 'active') await assertNotLastSuperAdmin(user._id);

  await user.softDelete(ctx.actor.id);
  await revokeSessions({ id: user._id, type: 'staff' });
  await audit(ctx, { action: 'staff.delete', entity: 'StaffUser', entityId: user._id, before: user });
}

export async function restoreStaff(id, ctx) {
  const user = await loadStaff(id, { withDeleted: true });
  if (!user.deletedAt) throw badRequest('This account is not deleted', 'NOT_DELETED');
  await assertCanManage(ctx, { currentRole: await Role.findById(user.roleId).select('permissions').lean() });

  await user.restore(ctx.actor.id);
  await audit(ctx, { action: 'staff.restore', entity: 'StaffUser', entityId: user._id });
  return getStaff(user._id);
}

// ── Logged-in staff: own profile ────────────────────────────────────────────
export async function updateOwnProfile(ctx, data) {
  const user = await loadStaff(ctx.actor.id);
  const before = user.toObject();
  user.set({ ...data, phone: data.phone === null ? undefined : (data.phone ?? user.phone), updatedBy: ctx.actor.id });
  await user.save();
  await audit(ctx, { action: 'staff.update_profile', entity: 'StaffUser', entityId: user._id, before, after: user });
  return getStaff(user._id);
}

export async function changeOwnPassword(ctx, { currentPassword, newPassword }) {
  const user = await StaffUser.findById(ctx.actor.id).select('+passwordHash');
  if (!user) throw unauthorized('Account not found', 'ACCOUNT_NOT_FOUND');
  if (!(await verifyPassword(user.passwordHash, currentPassword))) {
    throw badRequest('Current password is incorrect', 'WRONG_PASSWORD');
  }

  await StaffUser.updateOne(
    { _id: user._id },
    { $set: { passwordHash: await hashPassword(newPassword), passwordChangedAt: new Date() }, $inc: { tokenVersion: 1 } },
  );
  // Keep this device logged in, log out all others.
  const sessionsEnded = await revokeSessions({ id: user._id, type: 'staff' }, { exceptFamilyId: ctx.actor.sessionId });

  await audit(ctx, { action: 'staff.change_password', entity: 'StaffUser', entityId: user._id, meta: { sessionsEnded } });
  return { message: 'Password changed. Other devices have been logged out.', sessionsEnded };
}

export async function setOwnTwoFactor(ctx, { enabled, currentPassword }) {
  const user = await StaffUser.findById(ctx.actor.id).select('+passwordHash');
  if (!user) throw unauthorized('Account not found', 'ACCOUNT_NOT_FOUND');
  if (!(await verifyPassword(user.passwordHash, currentPassword))) {
    throw badRequest('Current password is incorrect', 'WRONG_PASSWORD');
  }
  await StaffUser.updateOne({ _id: user._id }, { $set: { twoFactorEnabled: enabled } });
  await audit(ctx, { action: enabled ? 'staff.2fa_on' : 'staff.2fa_off', entity: 'StaffUser', entityId: user._id });
  return getStaff(user._id);
}
