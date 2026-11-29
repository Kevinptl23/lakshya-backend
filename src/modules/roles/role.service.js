import { Role, StaffUser } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { groupedPermissions } from '../../core/permissions.js';
import { clearRoleCache, getRolePermissions } from '../../core/middlewares/authorize.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';

const SUPER_ADMIN_ROLE = 'super_admin';

const toDTO = (role, staffCount) => ({
  id: role._id,
  name: role.name,
  label: role.label,
  description: role.description ?? '',
  permissions: role.permissions,
  isSystem: role.isSystem,
  ...(staffCount !== undefined && { staffCount }),
  createdAt: role.createdAt,
  updatedAt: role.updatedAt,
});

async function staffCounts() {
  const rows = await StaffUser.aggregate([{ $group: { _id: '$roleId', count: { $sum: 1 } } }]);
  return new Map(rows.map((r) => [String(r._id), r.count]));
}

/** Only someone with full access ("*") may hand out full access. */
async function assertCanGrant(ctx, permissions) {
  if (!permissions?.includes('*')) return;
  const mine = await getRolePermissions(ctx.actor.roleId);
  if (!mine.includes('*')) {
    throw forbidden('Only a Super Admin can give full access', 'CANNOT_GRANT_FULL_ACCESS');
  }
}

export const listPermissions = () => groupedPermissions();

export async function listRoles() {
  const [roles, counts] = await Promise.all([Role.find().sort({ isSystem: -1, label: 1 }).lean(), staffCounts()]);
  return roles.map((r) => toDTO(r, counts.get(String(r._id)) ?? 0));
}

export async function getRole(id) {
  const role = await Role.findById(id).lean();
  if (!role) throw notFound('Role not found');
  const staffCount = await StaffUser.countDocuments({ roleId: id });
  return toDTO(role, staffCount);
}

export async function createRole(data, ctx) {
  await assertCanGrant(ctx, data.permissions);
  if (await Role.exists({ name: data.name })) throw conflict('A role with this key already exists', 'ROLE_EXISTS');

  const role = await Role.create({ ...data, isSystem: false, createdBy: ctx.actor.id, updatedBy: ctx.actor.id });
  await audit(ctx, { action: 'role.create', entity: 'Role', entityId: role._id, after: role });
  return toDTO(role.toObject(), 0);
}

export async function updateRole(id, data, ctx) {
  const role = await Role.findById(id);
  if (!role) throw notFound('Role not found');

  if (data.permissions) {
    if (role.name === SUPER_ADMIN_ROLE) {
      throw badRequest('Super Admin permissions cannot be changed', 'SYSTEM_ROLE_LOCKED');
    }
    await assertCanGrant(ctx, data.permissions);
  }

  const before = role.toObject();
  role.set({ ...data, updatedBy: ctx.actor.id });
  await role.save();
  clearRoleCache(role._id);

  await audit(ctx, { action: 'role.update', entity: 'Role', entityId: role._id, before, after: role });
  return getRole(role._id);
}

export async function deleteRole(id, ctx) {
  const role = await Role.findById(id);
  if (!role) throw notFound('Role not found');
  if (role.isSystem) throw badRequest('Built-in roles cannot be deleted', 'SYSTEM_ROLE_LOCKED');

  const inUse = await StaffUser.countDocuments({ roleId: id }).setOptions({ withDeleted: true });
  if (inUse) throw conflict(`This role is assigned to ${inUse} staff account(s). Move them to another role first.`, 'ROLE_IN_USE');

  await role.deleteOne();
  clearRoleCache(role._id);
  await audit(ctx, { action: 'role.delete', entity: 'Role', entityId: role._id, before: role });
}
