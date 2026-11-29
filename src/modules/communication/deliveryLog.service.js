import crypto from 'node:crypto';
import env from '../../config/env.js';
import { EmailLog, EmailSuppression, EmailCampaign } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { AppError, badRequest, notFound, unauthorized } from '../../core/errors.js';
import { paginationMeta } from '../../core/http.js';
import { escapeRegex } from '../../core/validators.js';
import { enqueue } from '../../lib/queue.js';
import { isSensitiveTemplate } from './defaultTemplates.js';

// ── Delivery log ────────────────────────────────────────────────────────────
const logDTO = (l) => ({
  id: l._id,
  to: l.to,
  toType: l.toType,
  templateKey: l.templateKey ?? null,
  subject: l.subject ?? null,
  category: l.category,
  campaignId: l.campaignId ?? null,
  status: l.status,
  error: l.error ?? null,
  attempts: l.attempts,
  sentAt: l.sentAt ?? null,
  deliveredAt: l.deliveredAt ?? null,
  resendOf: l.resendOf ?? null,
  createdAt: l.createdAt,
});

export async function listLogs({ page, limit, status, to, campaignId, templateKey, from, until }) {
  const filter = {};
  if (status) filter.status = status;
  if (to) filter.to = new RegExp(escapeRegex(to.toLowerCase()));
  if (campaignId) filter.campaignId = campaignId;
  if (templateKey) filter.templateKey = templateKey;
  if (from || until) filter.createdAt = { ...(from ? { $gte: from } : {}), ...(until ? { $lte: until } : {}) };
  const [rows, total] = await Promise.all([
    EmailLog.find(filter).select('-meta').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    EmailLog.countDocuments(filter),
  ]);
  return { items: rows.map(logDTO), meta: paginationMeta({ page, limit }, total) };
}

/** Send a logged email again (new log row). Codes and reset links can never be re-sent. */
export async function resend(id, ctx) {
  const log = await EmailLog.findById(id).lean();
  if (!log) throw notFound('Email not found');
  if (isSensitiveTemplate(log.templateKey)) throw badRequest('Login codes and password links cannot be re-sent. Ask the person to request a new one.', 'CANNOT_RESEND');
  if (await EmailSuppression.exists({ email: log.to, scope: 'all' })) throw badRequest('This address is on the do-not-email list', 'SUPPRESSED');

  const copy = await EmailLog.create({
    to: log.to,
    toType: log.toType,
    toId: log.toId,
    templateKey: log.templateKey,
    category: log.category,
    campaignId: log.campaignId,
    meta: log.meta,
    resendOf: log._id,
  });
  await enqueue('email.send', { logId: String(copy._id) }, { jobId: `email:${copy._id}` });
  await audit(ctx, { action: 'email.resend', entity: 'EmailLog', entityId: copy._id, meta: { original: log._id } });
  return logDTO(copy.toObject());
}

// ── Suppression list ────────────────────────────────────────────────────────
export async function listSuppressions({ page, limit, q, reason }) {
  const filter = {};
  if (q) filter.email = new RegExp(escapeRegex(q.toLowerCase()));
  if (reason) filter.reason = reason;
  const [rows, total] = await Promise.all([
    EmailSuppression.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    EmailSuppression.countDocuments(filter),
  ]);
  return {
    items: rows.map((s) => ({ id: s._id, email: s.email, reason: s.reason, scope: s.scope, detail: s.detail ?? null, createdAt: s.createdAt })),
    meta: paginationMeta({ page, limit }, total),
  };
}

export async function addSuppression({ email, scope, detail }, ctx) {
  const doc = await EmailSuppression.findOneAndUpdate(
    { email },
    { $set: { reason: 'manual', scope, detail } },
    { upsert: true, new: true, runValidators: true },
  ).lean();
  await audit(ctx, { action: 'suppression.add', entity: 'EmailSuppression', entityId: doc._id, meta: { email, scope } });
  return { id: doc._id, email: doc.email, reason: doc.reason, scope: doc.scope };
}

export async function removeSuppression(id, ctx) {
  const doc = await EmailSuppression.findByIdAndDelete(id).lean();
  if (!doc) throw notFound('Address not found on the list');
  await audit(ctx, { action: 'suppression.remove', entity: 'EmailSuppression', entityId: doc._id, before: doc });
}

// ── Provider webhook ────────────────────────────────────────────────────────

/**
 * The provider signs the raw request body with EMAIL_WEBHOOK_SECRET (HMAC-SHA256, hex),
 * sent in the "X-Webhook-Signature" header (a "sha256=" prefix is allowed).
 */
export function assertWebhookSignature(rawBody, header) {
  if (!env.EMAIL_WEBHOOK_SECRET) throw new AppError(503, 'WEBHOOK_DISABLED', 'Email webhooks are not configured');
  const given = String(header ?? '').replace(/^sha256=/, '');
  const expected = crypto.createHmac('sha256', env.EMAIL_WEBHOOK_SECRET).update(rawBody ?? '').digest('hex');
  const ok = given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  if (!ok) throw unauthorized('Invalid signature', 'INVALID_SIGNATURE');
}

/** delivered → log updated; bounced / complained → also never email that address again. */
export async function handleDeliveryEvents({ events }) {
  let processed = 0;
  for (const e of events) {
    const log = e.messageId ? await EmailLog.findOne({ providerMessageId: e.messageId }) : null;
    const email = (log?.to ?? e.email)?.toLowerCase();

    if (log) {
      if (e.type === 'delivered' && log.status === 'sent') log.set({ status: 'delivered', deliveredAt: new Date() });
      if (e.type === 'bounced' && log.status !== 'bounced') {
        log.set({ status: 'bounced', error: e.reason });
        if (log.campaignId) await EmailCampaign.updateOne({ _id: log.campaignId }, { $inc: { 'stats.bounced': 1 } });
      }
      if (e.type === 'complained') log.set({ status: 'complained', error: e.reason });
      if (e.type === 'failed') log.set({ status: 'failed', error: e.reason });
      await log.save();
    }
    if (email && (e.type === 'bounced' || e.type === 'complained')) {
      await EmailSuppression.updateOne(
        { email },
        { $set: { reason: e.type === 'bounced' ? 'bounce' : 'complaint', scope: 'all', detail: e.reason?.slice(0, 300) } },
        { upsert: true },
      );
    }
    processed += 1;
  }
  return { processed };
}
