import { ok } from '../../core/http.js';
import { actionContext } from '../../core/audit.js';
import { crudController } from '../../core/crud.js';
import * as settings from '../settings/settings.service.js';
import { assertPublicFiles } from '../media/file.service.js';
import * as cms from './cms.service.js';

const listWith = (fn) => async (req, res) => {
  const { items, meta } = await fn(req.valid.query);
  return ok(res, items, { meta });
};

// ── /admin/settings ──
export const getSettings = async (_req, res) => ok(res, await settings.getAdminSettings());
export async function updateSettings(req, res) {
  const body = req.valid.body;
  await assertPublicFiles([body.school?.logo, body.school?.favicon, body.brochureFile]);
  return ok(res, await settings.updateSettings(body, actionContext(req)));
}

// ── /admin/pages, /admin/banners, /admin/redirects ──
export const pages = { ...crudController(cms.pages), list: listWith(cms.listPages) };
export const banners = crudController(cms.banners, { listQuery: () => ({ sort: { order: 1, createdAt: -1 } }) });
export const redirects = { ...crudController(cms.redirects), list: listWith(cms.listRedirects) };

// ── /admin/menus ──
export const getMenus = async (_req, res) => ok(res, await cms.getMenus());
export const updateMenu = async (req, res) =>
  ok(res, await cms.updateMenu(req.valid.params.location, req.valid.body, actionContext(req)));
