import { Router } from 'express';
import authenticate from '../../core/middlewares/authenticate.js';
import authorize from '../../core/middlewares/authorize.js';
import validate from '../../core/middlewares/validate.js';
import upload from '../../core/middlewares/upload.js';
import { actionContext } from '../../core/audit.js';
import { ok, created } from '../../core/http.js';
import { PERMISSIONS as P } from '../../core/permissions.js';
import { idParams } from '../../core/validators.js';
import { sendExcel } from '../../lib/excel.js';
import * as v from './results.validation.js';
import * as results from './results.service.js';
import { resultTemplate } from './results.import.js';
import { startImport } from '../imports/import.service.js';

const read = authorize(P.RESULTS_READ);
const write = authorize(P.RESULTS_WRITE);
const publish = authorize(P.RESULTS_PUBLISH);
const id = (req) => req.valid.params.id;

// ── /admin/exams ──
export const examRouter = Router().use(authenticate('staff'));

examRouter.get('/', read, validate({ query: v.listExamsQuery }), async (req, res) => {
  const { items, meta } = await results.listExams(req.valid.query);
  return ok(res, items, { meta });
});
examRouter.post('/', write, validate({ body: v.createExamSchema }), async (req, res) => created(res, await results.createExam(req.valid.body, actionContext(req))));
examRouter.get('/:id', read, validate({ params: idParams }), async (req, res) => ok(res, await results.getExam(id(req))));
examRouter.patch('/:id', write, validate({ params: idParams, body: v.updateExamSchema }), async (req, res) =>
  ok(res, await results.updateExam(id(req), req.valid.body, actionContext(req))),
);
examRouter.delete('/:id', write, validate({ params: idParams }), async (req, res) => {
  await results.deleteExam(id(req), actionContext(req));
  return ok(res, { message: 'Exam deleted' });
});
examRouter.get('/:id/results/template', write, validate({ params: idParams, query: v.templateQuery }), async (req, res) => {
  await results.getExam(id(req)); // 404 when the exam does not exist
  return sendExcel(res, await resultTemplate(id(req), req.valid.query.classId), 'result-import-template');
});
examRouter.post('/:id/results/import', write, upload('spreadsheet', { required: true }), validate({ params: idParams }), async (req, res) => {
  await results.getExam(id(req));
  const job = await startImport({ type: 'results', file: req.file, context: { examId: id(req) } }, actionContext(req));
  return res.status(202).json({ success: true, data: job });
});
examRouter.post('/:id/publish', publish, validate({ params: idParams, body: v.publishSchema }), async (req, res) =>
  ok(res, await results.publishExam(id(req), req.valid.body, actionContext(req))),
);
examRouter.post('/:id/unpublish', publish, validate({ params: idParams }), async (req, res) => ok(res, await results.unpublishExam(id(req), actionContext(req))));

// ── /admin/results ──
export const resultRouter = Router().use(authenticate('staff'));

resultRouter.get('/', read, validate({ query: v.listResultsQuery }), async (req, res) => {
  const { items, meta } = await results.listResults(req.valid.query);
  return ok(res, items, { meta });
});
resultRouter.get('/:id', read, validate({ params: idParams }), async (req, res) => ok(res, await results.getResult(id(req))));
resultRouter.patch('/:id', write, validate({ params: idParams, body: v.updateResultSchema }), async (req, res) =>
  ok(res, await results.updateResult(id(req), req.valid.body, actionContext(req))),
);
resultRouter.get('/:id/download', read, validate({ params: idParams }), async (req, res) =>
  ok(res, await results.adminResultDownload(id(req), actionContext(req))),
);
