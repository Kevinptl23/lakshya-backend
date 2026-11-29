import { ok, created } from '../../core/http.js';
import { actionContext } from '../../core/audit.js';
import * as staffService from './staff.service.js';

const id = (req) => req.valid.params.id;

// ── /api/v1/admin/staff ──
export async function list(req, res) {
  const { items, meta } = await staffService.listStaff(req.valid.query);
  return ok(res, items, { meta });
}

export const get = async (req, res) => ok(res, await staffService.getStaff(id(req)));

export const create = async (req, res) =>
  created(res, await staffService.createStaff(req.valid.body, actionContext(req)));

export const update = async (req, res) =>
  ok(res, await staffService.updateStaff(id(req), req.valid.body, actionContext(req)));

export const resetPassword = async (req, res) =>
  ok(res, await staffService.resetStaffPassword(id(req), req.valid.body, actionContext(req)));

export const unlock = async (req, res) => ok(res, await staffService.unlockStaff(id(req), actionContext(req)));

export async function remove(req, res) {
  await staffService.deleteStaff(id(req), actionContext(req));
  return ok(res, { message: 'Staff account deleted' });
}

export const restore = async (req, res) => ok(res, await staffService.restoreStaff(id(req), actionContext(req)));

// ── /api/v1/admin/me (own account) ──
export const updateProfile = async (req, res) =>
  ok(res, await staffService.updateOwnProfile(actionContext(req), req.valid.body));

export const changePassword = async (req, res) =>
  ok(res, await staffService.changeOwnPassword(actionContext(req), req.valid.body));

export const setTwoFactor = async (req, res) =>
  ok(res, await staffService.setOwnTwoFactor(actionContext(req), req.valid.body));
