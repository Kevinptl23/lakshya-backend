import { Router } from 'express';
import authenticate from '../../core/middlewares/authenticate.js';
import authorize from '../../core/middlewares/authorize.js';
import validate from '../../core/middlewares/validate.js';
import { actionContext } from '../../core/audit.js';
import { ok, created } from '../../core/http.js';
import { PERMISSIONS as P } from '../../core/permissions.js';
import { idParams } from '../../core/validators.js';
import * as v from './communication.validation.js';
import * as templates from './templates.service.js';
import * as campaigns from './campaigns.service.js';
import * as delivery from './deliveryLog.service.js';

const staff = authenticate('staff');
const id = (req) => req.valid.params.id;
const key = (req) => req.valid.params.key;
const paged = (fn) => async (req, res) => {
  const { items, meta } = await fn(req.valid.query);
  return ok(res, items, { meta });
};

// ── /admin/email-templates (communication:manage) ──
export const templateRouter = Router().use(staff, authorize(P.COMMUNICATION_MANAGE));
templateRouter.get('/', async (_req, res) => ok(res, await templates.listTemplates()));
templateRouter.get('/:key', validate({ params: v.templateParams }), async (req, res) => ok(res, await templates.getTemplateForAdmin(key(req))));
templateRouter.put('/:key', validate({ params: v.templateParams, body: v.saveTemplateSchema }), async (req, res) =>
  ok(res, await templates.saveTemplate(key(req), req.valid.body, actionContext(req))),
);
templateRouter.delete('/:key', validate({ params: v.templateParams }), async (req, res) => ok(res, await templates.deleteTemplate(key(req), actionContext(req))));
templateRouter.post('/:key/preview', validate({ params: v.templateParams, body: v.previewSchema }), async (req, res) =>
  ok(res, await templates.previewTemplate(key(req), req.valid.body)),
);

// ── /admin/campaigns (communication:send) ──
export const campaignRouter = Router().use(staff, authorize(P.COMMUNICATION_SEND));
campaignRouter.get('/', validate({ query: v.listCampaignsQuery }), paged(campaigns.listCampaigns));
campaignRouter.post('/', validate({ body: v.createCampaignSchema }), async (req, res) => created(res, await campaigns.createCampaign(req.valid.body, actionContext(req))));
campaignRouter.get('/:id', validate({ params: idParams }), async (req, res) => ok(res, await campaigns.getCampaign(id(req))));
campaignRouter.patch('/:id', validate({ params: idParams, body: v.updateCampaignSchema }), async (req, res) =>
  ok(res, await campaigns.updateCampaign(id(req), req.valid.body, actionContext(req))),
);
campaignRouter.delete('/:id', validate({ params: idParams }), async (req, res) => {
  await campaigns.deleteCampaign(id(req), actionContext(req));
  return ok(res, { message: 'Campaign deleted' });
});
campaignRouter.get('/:id/audience', validate({ params: idParams }), async (req, res) => ok(res, await campaigns.countAudience(id(req))));
campaignRouter.get('/:id/delivery', validate({ params: idParams }), async (req, res) => ok(res, await campaigns.campaignDelivery(id(req))));
campaignRouter.post('/:id/send', validate({ params: idParams }), async (req, res) => ok(res, await campaigns.sendNow(id(req), actionContext(req))));
campaignRouter.post('/:id/schedule', validate({ params: idParams, body: v.scheduleSchema }), async (req, res) =>
  ok(res, await campaigns.schedule(id(req), req.valid.body, actionContext(req))),
);
campaignRouter.post('/:id/cancel', validate({ params: idParams }), async (req, res) => ok(res, await campaigns.cancel(id(req), actionContext(req))));

// ── /admin/email-logs (communication:send) ──
export const emailLogRouter = Router().use(staff, authorize(P.COMMUNICATION_SEND));
emailLogRouter.get('/', validate({ query: v.listLogsQuery }), paged(delivery.listLogs));
emailLogRouter.post('/:id/resend', validate({ params: idParams }), async (req, res) => ok(res, await delivery.resend(id(req), actionContext(req))));

// ── /admin/suppressions (communication:manage) ──
export const suppressionRouter = Router().use(staff, authorize(P.COMMUNICATION_MANAGE));
suppressionRouter.get('/', validate({ query: v.listSuppressionsQuery }), paged(delivery.listSuppressions));
suppressionRouter.post('/', validate({ body: v.addSuppressionSchema }), async (req, res) => created(res, await delivery.addSuppression(req.valid.body, actionContext(req))));
suppressionRouter.delete('/:id', validate({ params: idParams }), async (req, res) => {
  await delivery.removeSuppression(id(req), actionContext(req));
  return ok(res, { message: 'Address removed from the list' });
});

// ── /webhooks/email (called by the email provider, signed) ──
export const webhookRouter = Router();
webhookRouter.post(
  '/events',
  (req, _res, next) => {
    delivery.assertWebhookSignature(req.rawBody, req.get('x-webhook-signature'));
    next();
  },
  validate({ body: v.webhookEventsSchema }),
  async (req, res) => ok(res, await delivery.handleDeliveryEvents(req.valid.body)),
);
