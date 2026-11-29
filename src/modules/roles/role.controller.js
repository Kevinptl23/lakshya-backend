import { ok, created } from '../../core/http.js';
import { actionContext } from '../../core/audit.js';
import * as roleService from './role.service.js';

// GET /api/v1/admin/roles/permissions
export const listPermissions = (_req, res) => ok(res, roleService.listPermissions());

// GET /api/v1/admin/roles
export const list = async (_req, res) => ok(res, await roleService.listRoles());

// GET /api/v1/admin/roles/:id
export const get = async (req, res) => ok(res, await roleService.getRole(req.valid.params.id));

// POST /api/v1/admin/roles
export const create = async (req, res) => created(res, await roleService.createRole(req.valid.body, actionContext(req)));

// PATCH /api/v1/admin/roles/:id
export const update = async (req, res) =>
  ok(res, await roleService.updateRole(req.valid.params.id, req.valid.body, actionContext(req)));

// DELETE /api/v1/admin/roles/:id
export async function remove(req, res) {
  await roleService.deleteRole(req.valid.params.id, actionContext(req));
  return ok(res, { message: 'Role deleted' });
}
