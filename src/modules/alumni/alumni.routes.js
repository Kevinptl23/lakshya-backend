import { Router } from 'express';
import { z } from 'zod';
import authenticate from '../../core/middlewares/authenticate.js';
import authorize from '../../core/middlewares/authorize.js';
import validate from '../../core/middlewares/validate.js';
import upload from '../../core/middlewares/upload.js';
import { mountCrud, crudController } from '../../core/crud.js';
import { actionContext } from '../../core/audit.js';
import { ok, created } from '../../core/http.js';
import { PERMISSIONS as P } from '../../core/permissions.js';
import { idParams, slug } from '../../core/validators.js';
import { sendExcel } from '../../lib/excel.js';
import * as v from './alumni.validation.js';
import * as alumni from './alumni.service.js';
import * as portal from './alumniPortal.service.js';

const id = (req) => req.valid.params.id;
const staff = [authenticate('staff'), authorize(P.ALUMNI_MANAGE)];
const paged = (fn) => async (req, res) => {
  const { items, meta } = await fn(req.valid.query);
  return ok(res, items, { meta });
};

// ── /admin/alumni ──
export const adminRouter = Router().use(...staff);
adminRouter.get('/', validate({ query: v.listAlumniQuery }), paged(alumni.listAlumni));
adminRouter.get('/export', validate({ query: v.exportAlumniQuery }), async (req, res) =>
  sendExcel(res, await alumni.exportAlumni(req.valid.query), req.valid.query.batch ? `alumni-${req.valid.query.batch}` : 'alumni'),
);
adminRouter.get('/pledges', validate({ query: v.listPledgesQuery }), paged(alumni.listPledges));
adminRouter.patch('/pledges/:id', validate({ params: idParams, body: v.updatePledgeSchema }), async (req, res) =>
  ok(res, await alumni.updatePledge(id(req), req.valid.body, actionContext(req))),
);
adminRouter.get('/:id', validate({ params: idParams }), async (req, res) => ok(res, await alumni.getAlumni(id(req))));
adminRouter.patch('/:id', validate({ params: idParams, body: v.adminUpdateAlumniSchema }), async (req, res) =>
  ok(res, await alumni.updateAlumni(id(req), req.valid.body, actionContext(req))),
);
adminRouter.delete('/:id', validate({ params: idParams }), async (req, res) => {
  await alumni.deleteAlumni(id(req), actionContext(req));
  return ok(res, { message: 'Alumni account deleted' });
});
adminRouter.post('/:id/approve', validate({ params: idParams }), async (req, res) => ok(res, await alumni.approveAlumni(id(req), actionContext(req))));
adminRouter.post('/:id/reject', validate({ params: idParams, body: v.rejectSchema }), async (req, res) =>
  ok(res, await alumni.rejectAlumni(id(req), req.valid.body, actionContext(req))),
);
adminRouter.get('/:id/photo', validate({ params: idParams }), async (req, res) => ok(res, await alumni.photoUrl(id(req))));

// ── /admin/alumni-events ──
export const eventRouter = Router().use(...staff);
eventRouter.get('/:id/registrations', validate({ params: idParams }), async (req, res) => ok(res, await alumni.eventRegistrations(id(req))));
mountCrud(eventRouter, crudController(alumni.events, { listQuery: () => ({ sort: { startAt: -1 } }) }), {
  validate,
  idParams,
  createSchema: v.createEventSchema,
  updateSchema: v.updateEventSchema,
});

// ── /admin/alumni-stories ──
export const storyRouter = mountCrud(Router().use(...staff), crudController(alumni.stories, { listQuery: () => ({ sort: { createdAt: -1 } }) }), {
  validate,
  idParams,
  createSchema: v.createStorySchema,
  updateSchema: v.updateStorySchema,
});

// ── /alumni (portal for approved alumni) ──
export const portalRouter = Router().use(authenticate('alumni'), (_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});
const ctx = actionContext;

portalRouter.get('/profile', async (req, res) => ok(res, await portal.getProfile(ctx(req))));
portalRouter.patch('/profile', validate({ body: v.updateProfileSchema }), async (req, res) => ok(res, await portal.updateProfile(ctx(req), req.valid.body)));
portalRouter.post('/profile/photo', upload('image', { required: true }), async (req, res) => ok(res, await portal.setPhoto(ctx(req), req.file)));
portalRouter.get('/profile/photo', async (req, res) => ok(res, await alumni.photoUrl(req.auth.id)));
portalRouter.get('/directory', validate({ query: v.directoryQuery }), paged(portal.directory));
portalRouter.get('/directory/:id', validate({ params: idParams }), async (req, res) => ok(res, await portal.directoryProfile(id(req))));
portalRouter.get('/directory/:id/photo', validate({ params: idParams }), async (req, res) => ok(res, await alumni.photoUrl(id(req), { directoryOnly: true })));
portalRouter.get('/news', async (_req, res) => ok(res, await portal.news()));
portalRouter.get('/stories', async (_req, res) => ok(res, await portal.stories()));
portalRouter.get('/gallery', async (_req, res) => ok(res, await portal.gallery()));
portalRouter.get('/gallery/:slug', validate({ params: z.object({ slug }) }), async (req, res) => ok(res, await portal.galleryAlbum(req.valid.params.slug)));
portalRouter.get('/events', async (req, res) => ok(res, await portal.listEvents(ctx(req))));
portalRouter.post('/events/:id/register', validate({ params: idParams, body: v.registerEventSchema }), async (req, res) =>
  created(res, await portal.register(ctx(req), id(req), req.valid.body)),
);
portalRouter.delete('/events/:id/register', validate({ params: idParams }), async (req, res) => ok(res, await portal.unregister(ctx(req), id(req))));
portalRouter.get('/pledges', async (req, res) => ok(res, await portal.myPledges(ctx(req))));
portalRouter.post('/pledges', validate({ body: v.pledgeSchema }), async (req, res) => created(res, await portal.createPledge(ctx(req), req.valid.body)));
