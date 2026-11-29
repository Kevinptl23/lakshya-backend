import { Router } from 'express';
import authenticate from '../../core/middlewares/authenticate.js';
import authorize from '../../core/middlewares/authorize.js';
import validate from '../../core/middlewares/validate.js';
import { actionContext } from '../../core/audit.js';
import { ok } from '../../core/http.js';
import { PERMISSIONS as P } from '../../core/permissions.js';
import { idParams } from '../../core/validators.js';
import { sendExcel } from '../../lib/excel.js';
import * as v from './inquiries.validation.js';
import * as inquiries from './inquiries.service.js';

const guard = [authenticate('staff'), authorize(P.INQUIRIES_MANAGE)];
const id = (req) => req.valid.params.id;

// ── /admin/inquiries ──
export const inquiryRouter = Router().use(...guard);
inquiryRouter.get('/', validate({ query: v.listInquiriesQuery }), async (req, res) => {
  const { items, meta } = await inquiries.listInquiries(req.valid.query);
  return ok(res, items, { meta });
});
inquiryRouter.get('/export', validate({ query: v.exportInquiriesQuery }), async (req, res) =>
  sendExcel(res, await inquiries.exportInquiries(req.valid.query), 'inquiries'),
);
inquiryRouter.get('/:id', validate({ params: idParams }), async (req, res) => ok(res, await inquiries.getInquiry(id(req))));
inquiryRouter.patch('/:id', validate({ params: idParams, body: v.updateInquirySchema }), async (req, res) =>
  ok(res, await inquiries.updateInquiry(id(req), req.valid.body, actionContext(req))),
);
inquiryRouter.post('/:id/notes', validate({ params: idParams, body: v.addNoteSchema }), async (req, res) =>
  ok(res, await inquiries.addInquiryNote(id(req), req.valid.body, actionContext(req))),
);
inquiryRouter.delete('/:id', validate({ params: idParams }), async (req, res) => {
  await inquiries.deleteInquiry(id(req), actionContext(req));
  return ok(res, { message: 'Inquiry deleted' });
});

// ── /admin/subscribers ──
export const subscriberRouter = Router().use(...guard);
subscriberRouter.get('/', validate({ query: v.listSubscribersQuery }), async (req, res) => {
  const { items, meta } = await inquiries.listSubscribers(req.valid.query);
  return ok(res, items, { meta });
});
subscriberRouter.get('/export', validate({ query: v.listSubscribersQuery.omit({ page: true, limit: true }) }), async (req, res) =>
  sendExcel(res, await inquiries.exportSubscribers(req.valid.query), 'subscribers'),
);
subscriberRouter.delete('/:id', validate({ params: idParams }), async (req, res) => {
  await inquiries.deleteSubscriber(id(req), actionContext(req));
  return ok(res, { message: 'Subscriber removed' });
});
