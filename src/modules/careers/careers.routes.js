import { Router } from 'express';
import authenticate from '../../core/middlewares/authenticate.js';
import authorize from '../../core/middlewares/authorize.js';
import validate from '../../core/middlewares/validate.js';
import { crudController, mountCrud } from '../../core/crud.js';
import { actionContext } from '../../core/audit.js';
import { ok } from '../../core/http.js';
import { PERMISSIONS as P } from '../../core/permissions.js';
import { idParams } from '../../core/validators.js';
import { sendExcel } from '../../lib/excel.js';
import * as v from './careers.validation.js';
import * as careers from './careers.service.js';

const guard = [authenticate('staff'), authorize(P.CAREERS_MANAGE)];

// ── /admin/jobs ──
const jobController = {
  ...crudController(careers.jobs),
  async list(req, res) {
    const { items, meta } = await careers.listJobs(req.valid.query);
    return ok(res, items, { meta });
  },
};
export const jobRouter = mountCrud(Router().use(...guard), jobController, {
  validate,
  idParams,
  listQuery: v.listJobsQuery,
  createSchema: v.createJobSchema,
  updateSchema: v.updateJobSchema,
});

// ── /admin/job-applications ──
export const applicationRouter = Router().use(...guard);

applicationRouter.get('/', validate({ query: v.listApplicationsQuery }), async (req, res) => {
  const { items, meta } = await careers.listApplications(req.valid.query);
  return ok(res, items, { meta });
});
applicationRouter.get('/export', validate({ query: v.exportApplicationsQuery }), async (req, res) =>
  sendExcel(res, await careers.exportApplications(req.valid.query), 'job-applications'),
);
applicationRouter.get('/:id', validate({ params: idParams }), async (req, res) => ok(res, await careers.getApplication(req.valid.params.id)));
applicationRouter.get('/:id/resume', validate({ params: idParams }), async (req, res) =>
  ok(res, await careers.resumeUrl(req.valid.params.id, actionContext(req))),
);
applicationRouter.patch('/:id', validate({ params: idParams, body: v.updateApplicationSchema }), async (req, res) =>
  ok(res, await careers.updateApplication(req.valid.params.id, req.valid.body, actionContext(req))),
);
applicationRouter.delete('/:id', validate({ params: idParams }), async (req, res) => {
  await careers.deleteApplication(req.valid.params.id, actionContext(req));
  return ok(res, { message: 'Application deleted' });
});
