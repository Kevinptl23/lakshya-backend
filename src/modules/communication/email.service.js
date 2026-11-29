import Handlebars from 'handlebars';
import env from '../../config/env.js';
import logger from '../../core/logger.js';
import { EmailLog, EmailTemplate, EmailSuppression, EmailCampaign, UploadedFile } from '../../models/index.js';
import { enqueue } from '../../lib/queue.js';
import { sendMail } from '../../lib/mailer.js';
import { sign } from '../../lib/signing.js';
import { toPlainText } from '../../lib/html.js';
import storage from '../../lib/storage.js';
import { schoolInfo } from '../settings/settings.service.js';
import { DEFAULT_TEMPLATE_MAP, isSensitiveTemplate } from './defaultTemplates.js';

/**
 * The ONE way to send an email from anywhere in the app:
 *
 *   await sendEmail({ to, templateKey: 'result_published', data: { studentName, ... },
 *                     toType: 'guardian', toId: student._id, idempotencyKey: `result:${id}:${to}` })
 *
 * It never sends inside the request. It:
 *   1. skips addresses on the suppression list (bounced, complained, unsubscribed)
 *   2. writes an EmailLog row (status "queued") — the same idempotencyKey is never sent twice
 *   3. queues the "email.send" job, which renders the template and talks to the provider
 */
export const EMAIL_ATTEMPTS = 5;

const hbs = Handlebars.create();
const compiled = new Map(); // cache: `${key}:${updatedAt}` → { subject, html }

const LAYOUT = hbs.compile(`<!doctype html>
<html><body style="margin:0;padding:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:24px 0"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:6px;overflow:hidden">
<tr><td style="background:#1e3a8a;color:#ffffff;padding:18px 24px;font-size:20px;font-weight:bold">{{school.name}}</td></tr>
<tr><td style="padding:24px;color:#111827;font-size:15px;line-height:1.6">{{{body}}}</td></tr>
<tr><td style="padding:16px 24px;color:#6b7280;font-size:12px;line-height:1.5;border-top:1px solid #e5e7eb">
{{school.name}}{{#if school.address}} · {{school.address}}{{/if}}{{#if school.phone}} · {{school.phone}}{{/if}}
{{#if unsubscribeUrl}}<br><a href="{{unsubscribeUrl}}" style="color:#6b7280">Unsubscribe from announcements</a>{{/if}}
</td></tr></table></td></tr></table></body></html>`);

/** Template from the database if an admin edited it, otherwise the built-in one. */
export async function getTemplate(key) {
  const saved = await EmailTemplate.findOne({ key, active: true }).lean();
  if (saved) return { ...saved, sensitive: isSensitiveTemplate(key) };
  return DEFAULT_TEMPLATE_MAP.get(key) ?? null;
}

function compile(template) {
  const cacheKey = `${template.key}:${template.updatedAt?.valueOf() ?? 'default'}`;
  if (!compiled.has(cacheKey)) {
    if (compiled.size > 200) compiled.clear(); // old versions of edited templates
    compiled.set(cacheKey, { subject: hbs.compile(template.subject), html: hbs.compile(template.html) });
  }
  return compiled.get(cacheKey);
}

export const unsubscribeToken = (email) => sign('unsubscribe', { e: email });
export const unsubscribeUrl = (email) => `${env.API_URL}/api/v1/public/unsubscribe/${unsubscribeToken(email)}`;

/** Render subject + full HTML (layout included). Used by the job and by template preview. */
export async function render({ template, subject, html, data = {}, to, category }) {
  const school = await schoolInfo();
  const vars = { ...data, school, appUrl: env.APP_URL };
  let renderedSubject;
  let body;
  if (template) {
    const t = compile(template);
    renderedSubject = t.subject(vars);
    body = t.html(vars);
  } else {
    renderedSubject = hbs.compile(subject)(vars);
    body = hbs.compile(html)(vars);
  }
  const unsubscribe = category === 'announcement' && to ? unsubscribeUrl(to) : undefined;
  const fullHtml = LAYOUT({ school, body, unsubscribeUrl: unsubscribe });
  return { subject: renderedSubject.slice(0, 250), html: fullHtml, text: toPlainText(body), unsubscribe, school };
}

async function isSuppressed(email, category) {
  const s = await EmailSuppression.findOne({ email }).select('scope').lean();
  return Boolean(s && (s.scope === 'all' || category === 'announcement'));
}

/**
 * Queue an email. Returns { logId } or { skipped: 'suppressed' | 'duplicate' | 'no_address' }.
 * attachments: [{ filename, content: string, contentType }] or [{ fileId }] (UploadedFile)
 */
export async function sendEmail({
  to,
  templateKey,
  data = {},
  category,
  toType = 'other',
  toId,
  idempotencyKey,
  attachments = [],
  meta = {},
  campaignId,
}) {
  const email = String(to ?? '').trim().toLowerCase();
  if (!email) return { skipped: 'no_address' };

  let finalCategory = category;
  if (!finalCategory && templateKey) finalCategory = (await getTemplate(templateKey))?.category;
  finalCategory ??= 'transactional';

  if (await isSuppressed(email, finalCategory)) return { skipped: 'suppressed' };

  const sensitive = templateKey && isSensitiveTemplate(templateKey);
  let log;
  try {
    log = await EmailLog.create({
      to: email,
      toType,
      toId,
      templateKey,
      category: finalCategory,
      campaignId,
      idempotencyKey,
      // Variables are kept so the email can be re-sent, except codes / reset links.
      meta: { ...meta, vars: sensitive ? undefined : data, attachments: attachments.length ? attachments : undefined },
    });
  } catch (err) {
    if (err.code === 11000) return { skipped: 'duplicate' };
    throw err;
  }

  await enqueue('email.send', { logId: String(log._id), data: sensitive ? data : undefined }, { jobId: `email:${log._id}` });
  return { logId: log._id };
}

/** Send to several addresses (e.g. all guardians). Returns how many were queued. */
export async function sendEmailToMany(addresses, options) {
  let queued = 0;
  for (const to of new Set(addresses.filter(Boolean).map((a) => a.toLowerCase()))) {
    const res = await sendEmail({ ...options, to, idempotencyKey: options.idempotencyKey && `${options.idempotencyKey}:${to}` });
    if (res.logId) queued += 1;
  }
  return queued;
}

async function loadAttachments(list = []) {
  const out = [];
  for (const a of list) {
    if (a.fileId) {
      const file = await UploadedFile.findById(a.fileId).lean();
      if (file) out.push({ filename: file.originalName || 'attachment', content: await storage.get(file.key), contentType: file.mime });
    } else if (a.content) {
      out.push({ filename: a.filename, content: a.content, contentType: a.contentType });
    }
  }
  return out;
}

const campaignInc = (log, field) =>
  log.campaignId ? EmailCampaign.updateOne({ _id: log.campaignId }, { $inc: { [`stats.${field}`]: 1 } }) : null;

/** Job "email.send": render and deliver one queued email. Safe to run twice. */
export async function deliverEmail({ logId, data }, { attempt = 1 } = {}) {
  const log = await EmailLog.findById(logId);
  if (!log || log.status !== 'queued') return; // already sent or given up: never send twice

  try {
    let content;
    if (log.campaignId && !log.templateKey) {
      const campaign = await EmailCampaign.findById(log.campaignId).select('subject html').lean();
      content = await render({ subject: campaign.subject, html: campaign.html, data: log.meta?.vars, to: log.to, category: log.category });
    } else {
      const template = await getTemplate(log.templateKey);
      if (!template) throw new Error(`Email template "${log.templateKey}" not found`);
      content = await render({ template, data: data ?? log.meta?.vars, to: log.to, category: log.category });
    }

    const headers = {};
    if (content.unsubscribe) {
      headers['List-Unsubscribe'] = `<${content.unsubscribe}>`;
      headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
    }
    const from = content.school.fromEmail ? `${content.school.fromName || content.school.name} <${content.school.fromEmail}>` : undefined;

    const result = await sendMail({
      from,
      to: log.to,
      replyTo: content.school.replyTo,
      subject: content.subject,
      html: content.html,
      text: content.text,
      headers,
      attachments: await loadAttachments(log.meta?.attachments),
    });

    log.set({ status: 'sent', subject: content.subject, provider: result.provider, providerMessageId: result.messageId, sentAt: new Date(), error: undefined });
    log.attempts += 1;
    await log.save();
    await campaignInc(log, 'sent');
  } catch (err) {
    log.attempts += 1;
    log.error = String(err.message).slice(0, 500);
    const final = attempt >= EMAIL_ATTEMPTS;
    if (final) log.status = 'failed';
    await log.save();
    if (final) {
      await campaignInc(log, 'failed');
      logger.error({ err, logId }, 'Email failed permanently');
      return;
    }
    throw err; // let the queue retry
  }
}
