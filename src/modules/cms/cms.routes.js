import { Router } from 'express';
import authenticate from '../../core/middlewares/authenticate.js';
import authorize from '../../core/middlewares/authorize.js';
import validate from '../../core/middlewares/validate.js';
import { mountCrud } from '../../core/crud.js';
import { PERMISSIONS as P } from '../../core/permissions.js';
import { idParams } from '../../core/validators.js';
import * as v from './cms.validation.js';
import * as c from './cms.controller.js';

const staff = authenticate('staff');

// ── /admin/settings ──
export const settingsRouter = Router();
settingsRouter.use(staff, authorize(P.SETTINGS_MANAGE));
settingsRouter.get('/', c.getSettings);
settingsRouter.put('/', validate({ body: v.updateSettingsSchema }), c.updateSettings);

// ── /admin/pages ──
export const pageRouter = mountCrud(Router().use(staff, authorize(P.CMS_WRITE)), c.pages, {
  validate,
  idParams,
  listQuery: v.listPagesQuery,
  createSchema: v.createPageSchema,
  updateSchema: v.updatePageSchema,
});

// ── /admin/menus ──
export const menuRouter = Router();
menuRouter.use(staff, authorize(P.CMS_WRITE));
menuRouter.get('/', c.getMenus);
menuRouter.put('/:location', validate({ params: v.menuParams, body: v.updateMenuSchema }), c.updateMenu);

// ── /admin/banners ──
export const bannerRouter = mountCrud(Router().use(staff, authorize(P.CMS_WRITE)), c.banners, {
  validate,
  idParams,
  createSchema: v.createBannerSchema,
  updateSchema: v.updateBannerSchema,
});

// ── /admin/redirects ──
export const redirectRouter = mountCrud(Router().use(staff, authorize(P.CMS_WRITE)), c.redirects, {
  validate,
  idParams,
  listQuery: v.listRedirectsQuery,
  createSchema: v.createRedirectSchema,
  updateSchema: v.updateRedirectSchema,
});
