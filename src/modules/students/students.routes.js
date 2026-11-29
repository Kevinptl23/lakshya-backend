import { Router } from 'express';
import authenticate from '../../core/middlewares/authenticate.js';
import authorize, { authorizeAny } from '../../core/middlewares/authorize.js';
import validate from '../../core/middlewares/validate.js';
import upload from '../../core/middlewares/upload.js';
import { actionContext } from '../../core/audit.js';
import { ok, created } from '../../core/http.js';
import { PERMISSIONS as P, hasPermission } from '../../core/permissions.js';
import { idParams, paginationQuery } from '../../core/validators.js';
import { sendExcel } from '../../lib/excel.js';
import * as v from './students.validation.js';
import * as students from './students.service.js';
import { promoteClass } from './promotion.service.js';
import { studentTemplate } from './students.import.js';
import * as imports from '../imports/import.service.js';

const read = authorize(P.STUDENTS_READ);
const write = authorize(P.STUDENTS_WRITE);
const id = (req) => req.valid.params.id;

// ── /admin/students ──
export const studentRouter = Router().use(authenticate('staff'));

studentRouter.get('/', read, validate({ query: v.listStudentsQuery }), async (req, res) => {
  const { items, meta } = await students.listStudents(req.valid.query);
  return ok(res, items, { meta });
});
studentRouter.get('/export', read, validate({ query: v.exportStudentsQuery }), async (req, res) =>
  sendExcel(res, await students.exportStudents(req.valid.query), 'students'),
);
studentRouter.get('/import-template', write, async (_req, res) => sendExcel(res, await studentTemplate(), 'student-import-template'));
studentRouter.post('/import', write, upload('spreadsheet', { required: true }), validate({ body: v.importBody }), async (req, res) =>
  res.status(202).json({
    success: true,
    data: await imports.startImport({ type: 'students', file: req.file, context: req.valid.body }, actionContext(req)),
  }),
);
studentRouter.post('/promote', write, validate({ body: v.promoteSchema }), async (req, res) =>
  ok(res, await promoteClass(req.valid.body, actionContext(req))),
);
studentRouter.post('/', write, validate({ body: v.createStudentSchema }), async (req, res) =>
  created(res, await students.createStudent(req.valid.body, actionContext(req))),
);
studentRouter.get('/:id', read, validate({ params: idParams }), async (req, res) => ok(res, await students.getStudent(id(req))));
studentRouter.patch('/:id', write, validate({ params: idParams, body: v.updateStudentSchema }), async (req, res) =>
  ok(res, await students.updateStudent(id(req), req.valid.body, actionContext(req))),
);
studentRouter.delete('/:id', write, validate({ params: idParams }), async (req, res) => {
  await students.deleteStudent(id(req), actionContext(req));
  return ok(res, { message: 'Student deleted' });
});
studentRouter.post('/:id/restore', write, validate({ params: idParams }), async (req, res) =>
  ok(res, await students.restoreStudent(id(req), actionContext(req))),
);
studentRouter.post('/:id/reset-credentials', write, validate({ params: idParams }), async (req, res) =>
  ok(res, await students.resetCredentials(id(req), actionContext(req))),
);
studentRouter.get('/:id/photo', read, validate({ params: idParams }), async (req, res) => ok(res, await students.photoUrl(id(req))));
studentRouter.post('/:id/photo', write, upload('image', { required: true }), validate({ params: idParams }), async (req, res) =>
  ok(res, await students.setPhoto(id(req), req.file, actionContext(req))),
);

// ── /admin/import-jobs (student and result imports) ──
export const importJobRouter = Router().use(authenticate('staff'), authorizeAny(P.STUDENTS_WRITE, P.RESULTS_WRITE));

/** Staff only see imports of the kinds they may run. */
const allowedTypes = (req) =>
  [hasPermission(req.auth.permissions, P.STUDENTS_WRITE) && 'students', hasPermission(req.auth.permissions, P.RESULTS_WRITE) && 'results'].filter(Boolean);

importJobRouter.get('/', validate({ query: paginationQuery }), async (req, res) =>
  ok(res, await imports.listImportJobs({ types: allowedTypes(req), ...req.valid.query })),
);
importJobRouter.get('/:id', validate({ params: idParams }), async (req, res) => ok(res, await imports.getImportJob(id(req), allowedTypes(req))));
importJobRouter.get('/:id/error-report', validate({ params: idParams }), async (req, res) =>
  ok(res, await imports.errorReportUrl(id(req), allowedTypes(req))),
);
