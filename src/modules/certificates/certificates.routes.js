import { Router } from 'express';
import authenticate from '../../core/middlewares/authenticate.js';
import authorize from '../../core/middlewares/authorize.js';
import validate from '../../core/middlewares/validate.js';
import upload from '../../core/middlewares/upload.js';
import { actionContext } from '../../core/audit.js';
import { ok, created } from '../../core/http.js';
import { PERMISSIONS as P } from '../../core/permissions.js';
import { idParams } from '../../core/validators.js';
import * as v from './certificates.validation.js';
import * as lc from './certificates.service.js';

const read = authorize(P.CERTIFICATES_READ);
const write = authorize(P.CERTIFICATES_WRITE);
const approve = authorize(P.CERTIFICATES_APPROVE);
const id = (req) => req.valid.params.id;

// ── /admin/certificates ──
export const certificateRouter = Router().use(authenticate('staff'));

certificateRouter.get('/', read, validate({ query: v.listCertificatesQuery }), async (req, res) => {
  const { items, meta } = await lc.listCertificates(req.valid.query);
  return ok(res, items, { meta });
});
certificateRouter.post('/', write, validate({ body: v.createCertificateSchema }), async (req, res) =>
  created(res, await lc.createCertificate(req.valid.body, actionContext(req))),
);
certificateRouter.post('/upload', write, upload('document', { required: true }), validate({ body: v.uploadCertificateSchema }), async (req, res) => {
  const { serialNo, ...body } = req.valid.body;
  return created(res, await lc.createCertificate(body, actionContext(req), { file: req.file, serialNo }));
});
certificateRouter.get('/:id', read, validate({ params: idParams }), async (req, res) => ok(res, await lc.getCertificate(id(req))));
certificateRouter.patch('/:id', write, validate({ params: idParams, body: v.updateCertificateSchema }), async (req, res) =>
  ok(res, await lc.updateCertificate(id(req), req.valid.body, actionContext(req))),
);
certificateRouter.post('/:id/approve', approve, validate({ params: idParams, body: v.optionalReasonSchema }), async (req, res) =>
  ok(res, await lc.approveCertificate(id(req), req.valid.body, actionContext(req))),
);
certificateRouter.post('/:id/reject', approve, validate({ params: idParams, body: v.reasonSchema }), async (req, res) =>
  ok(res, await lc.rejectCertificate(id(req), req.valid.body, actionContext(req))),
);
certificateRouter.post('/:id/issue', approve, validate({ params: idParams }), async (req, res) => ok(res, await lc.issueCertificate(id(req), actionContext(req))));
certificateRouter.post('/:id/duplicate', approve, validate({ params: idParams, body: v.reasonSchema }), async (req, res) =>
  created(res, await lc.duplicateCertificate(id(req), req.valid.body, actionContext(req))),
);
certificateRouter.get('/:id/download', read, validate({ params: idParams }), async (req, res) => ok(res, await lc.adminDownload(id(req), actionContext(req))));
