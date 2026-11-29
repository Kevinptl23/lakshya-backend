import { ok, created } from '../../core/http.js';
import { actionContext } from '../../core/audit.js';
import * as years from './academicYear.service.js';
import * as classes from './schoolClass.service.js';

const id = (req) => req.valid.params.id;

// ── /api/v1/admin/academic-years ──
export const listYears = async (_req, res) => ok(res, await years.listYears());
export const currentYear = async (_req, res) => ok(res, await years.getCurrentYear());
export const getYear = async (req, res) => ok(res, await years.getYear(id(req)));
export const createYear = async (req, res) => created(res, await years.createYear(req.valid.body, actionContext(req)));
export const updateYear = async (req, res) => ok(res, await years.updateYear(id(req), req.valid.body, actionContext(req)));
export const setCurrentYear = async (req, res) => ok(res, await years.setCurrentYear(id(req), actionContext(req)));
export async function deleteYear(req, res) {
  await years.deleteYear(id(req), actionContext(req));
  return ok(res, { message: 'Academic year deleted' });
}

// ── /api/v1/admin/classes ──
export const listClasses = async (req, res) => ok(res, await classes.listClasses(req.valid.query));
export const getClass = async (req, res) => ok(res, await classes.getClass(id(req)));
export const createClass = async (req, res) => created(res, await classes.createClass(req.valid.body, actionContext(req)));
export const updateClass = async (req, res) =>
  ok(res, await classes.updateClass(id(req), req.valid.body, actionContext(req)));
export const reorderClasses = async (req, res) =>
  ok(res, await classes.reorderClasses(req.valid.body.ids, actionContext(req)));
export async function deleteClass(req, res) {
  await classes.deleteClass(id(req), actionContext(req));
  return ok(res, { message: 'Class deleted' });
}
