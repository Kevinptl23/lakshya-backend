import { EmailCampaign, EmailLog, Student, Alumni, Subscriber, AcademicYear, UploadedFile } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';
import { paginationMeta } from '../../core/http.js';
import { cleanEmailHtml } from '../../lib/html.js';
import { enqueue, cancelJob } from '../../lib/queue.js';
import { sendEmail, getTemplate } from './email.service.js';

/**
 * Bulk email ("campaigns"): parents of a class / division / chosen students, alumni batches,
 * all alumni, or newsletter subscribers.
 *   draft → send now (sending → sent)  or  schedule (scheduled → sending → sent)  or  cancel
 * Sending happens in the background: recipients are collected in batches, each gets one email
 * (never twice: idempotency key per campaign + address). People who opted out are skipped.
 */
const EDITABLE = ['draft'];

async function toDTO(c) {
  return {
    id: c._id,
    title: c.title,
    templateKey: c.templateKey ?? null,
    subject: c.subject ?? null,
    html: c.html ?? null,
    category: c.category,
    audience: c.audience,
    attachments: c.attachments ?? [],
    status: c.status,
    scheduledAt: c.scheduledAt ?? null,
    startedAt: c.startedAt ?? null,
    completedAt: c.completedAt ?? null,
    stats: c.stats,
    createdAt: c.createdAt,
  };
}

async function findOrFail(id) {
  const campaign = await EmailCampaign.findById(id);
  if (!campaign) throw notFound('Campaign not found');
  return campaign;
}

async function prepare(data) {
  const out = { ...data };
  if (data.templateKey && !(await getTemplate(data.templateKey))) throw badRequest('Template not found', 'TEMPLATE_NOT_FOUND');
  if (data.html) out.html = cleanEmailHtml(data.html);
  if (data.attachments?.length && (await UploadedFile.countDocuments({ _id: { $in: data.attachments } })) !== data.attachments.length) {
    throw badRequest('An attachment was not found', 'FILE_NOT_FOUND');
  }
  return out;
}

export async function listCampaigns({ page, limit, status }) {
  const filter = status ? { status } : {};
  const [rows, total] = await Promise.all([
    EmailCampaign.find(filter).select('-html').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    EmailCampaign.countDocuments(filter),
  ]);
  return { items: await Promise.all(rows.map(toDTO)), meta: paginationMeta({ page, limit }, total) };
}

export const getCampaign = async (id) => toDTO((await findOrFail(id)).toObject());

export async function createCampaign(data, ctx) {
  const campaign = await EmailCampaign.create({ ...(await prepare(data)), createdBy: ctx.actor.id, updatedBy: ctx.actor.id });
  await audit(ctx, { action: 'campaign.create', entity: 'EmailCampaign', entityId: campaign._id, after: campaign });
  return getCampaign(campaign._id);
}

export async function updateCampaign(id, data, ctx) {
  const campaign = await findOrFail(id);
  if (!EDITABLE.includes(campaign.status)) throw conflict('Only draft campaigns can be edited', 'INVALID_TRANSITION');
  const before = campaign.toObject();
  campaign.set({ ...(await prepare(data)), updatedBy: ctx.actor.id });
  if (!campaign.templateKey && !(campaign.subject && campaign.html)) throw badRequest('Choose a template, or write a subject and a message', 'NO_CONTENT');
  await campaign.save();
  await audit(ctx, { action: 'campaign.update', entity: 'EmailCampaign', entityId: campaign._id, before, after: campaign });
  return getCampaign(id);
}

export async function deleteCampaign(id, ctx) {
  const campaign = await findOrFail(id);
  if (!['draft', 'cancelled'].includes(campaign.status)) throw conflict('Only draft or cancelled campaigns can be deleted', 'INVALID_TRANSITION');
  await campaign.softDelete(ctx.actor.id);
  await audit(ctx, { action: 'campaign.delete', entity: 'EmailCampaign', entityId: campaign._id });
}

// ── Recipients ──────────────────────────────────────────────────────────────
const fullName = (s) => [s.firstName, s.lastName].filter(Boolean).join(' ');

/**
 * Yields every recipient once: { email, toType, toId, vars }.
 * Students who opted out of announcements are skipped for announcement campaigns.
 */
export async function* recipients(campaign) {
  const { audience, category } = campaign;
  const announcement = category === 'announcement';
  const seen = new Set();
  const once = (email) => {
    const key = String(email ?? '').toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  };

  if (['class', 'division', 'students'].includes(audience.type)) {
    const filter = { status: 'active' };
    if (audience.type === 'students') filter._id = { $in: audience.studentIds };
    else {
      const yearId = audience.academicYearId ?? (await AcademicYear.findOne({ isCurrent: true }).select('_id').lean())?._id;
      filter['current.academicYearId'] = yearId;
      filter['current.classId'] = { $in: audience.classIds };
      if (audience.type === 'division') filter['current.division'] = { $in: audience.divisions };
    }
    if (announcement) filter['communicationPrefs.announcements'] = { $ne: false };
    for await (const s of Student.find(filter).select('firstName lastName admissionNo guardians').lean().cursor()) {
      for (const g of s.guardians ?? []) {
        if (once(g.email)) yield { email: g.email, toType: 'guardian', toId: s._id, vars: { name: g.name, studentName: fullName(s), admissionNo: s.admissionNo } };
      }
    }
    return;
  }

  if (audience.type === 'batch' || audience.type === 'all_alumni') {
    const filter = { status: 'approved' };
    if (audience.type === 'batch') filter.batchYear = { $in: audience.batchYears };
    if (announcement) filter['communicationPrefs.announcements'] = { $ne: false };
    for await (const a of Alumni.find(filter).select('name email batchYear').lean().cursor()) {
      if (once(a.email)) yield { email: a.email, toType: 'alumni', toId: a._id, vars: { name: a.name, batchYear: a.batchYear } };
    }
    return;
  }

  // subscribers
  for await (const s of Subscriber.find({ status: 'subscribed' }).select('email name').lean().cursor()) {
    if (once(s.email)) yield { email: s.email, toType: 'subscriber', vars: { name: s.name ?? '' } };
  }
}

/** How many people would get it (before the suppression list). */
export async function countAudience(id) {
  const campaign = (await findOrFail(id)).toObject();
  let total = 0;
  for await (const _ of recipients(campaign)) total += 1; // eslint-disable-line no-unused-vars
  return { recipients: total };
}

// ── Send / schedule / cancel ────────────────────────────────────────────────
export async function sendNow(id, ctx) {
  const campaign = await findOrFail(id);
  if (!['draft', 'scheduled'].includes(campaign.status)) throw conflict(`A ${campaign.status} campaign cannot be sent`, 'INVALID_TRANSITION');
  if (campaign.status === 'scheduled') await cancelJob('campaign.send', scheduleJobId(campaign));
  campaign.set({ status: 'sending', scheduledAt: undefined, updatedBy: ctx.actor.id });
  await campaign.save();
  await enqueue('campaign.send', { campaignId: String(campaign._id) }, { jobId: `campaign:${campaign._id}:now` });
  await audit(ctx, { action: 'campaign.send', entity: 'EmailCampaign', entityId: campaign._id });
  return getCampaign(id);
}

const scheduleJobId = (c) => `campaign:${c._id}:${c.scheduledAt?.valueOf()}`;

export async function schedule(id, { scheduledAt }, ctx) {
  const campaign = await findOrFail(id);
  if (!['draft', 'scheduled'].includes(campaign.status)) throw conflict(`A ${campaign.status} campaign cannot be scheduled`, 'INVALID_TRANSITION');
  if (campaign.status === 'scheduled') await cancelJob('campaign.send', scheduleJobId(campaign));
  campaign.set({ status: 'scheduled', scheduledAt, updatedBy: ctx.actor.id });
  await campaign.save();
  await enqueue('campaign.send', { campaignId: String(campaign._id), scheduledAt: scheduledAt.toISOString() }, { jobId: scheduleJobId(campaign), delayMs: scheduledAt - Date.now() });
  await audit(ctx, { action: 'campaign.schedule', entity: 'EmailCampaign', entityId: campaign._id, meta: { scheduledAt } });
  return getCampaign(id);
}

/** Stops a scheduled campaign, or a campaign that is still sending (emails already queued are delivered). */
export async function cancel(id, ctx) {
  const campaign = await findOrFail(id);
  if (!['draft', 'scheduled', 'sending'].includes(campaign.status)) throw conflict(`A ${campaign.status} campaign cannot be cancelled`, 'INVALID_TRANSITION');
  if (campaign.status === 'scheduled') await cancelJob('campaign.send', scheduleJobId(campaign));
  campaign.set({ status: 'cancelled', updatedBy: ctx.actor.id });
  await campaign.save();
  await audit(ctx, { action: 'campaign.cancel', entity: 'EmailCampaign', entityId: campaign._id });
  return getCampaign(id);
}

/** Job "campaign.send": queue one email per recipient. */
export async function runCampaign({ campaignId, scheduledAt }) {
  // A scheduled job only runs if the campaign is still scheduled for that exact time.
  const expected = scheduledAt ? { status: 'scheduled', scheduledAt: new Date(scheduledAt) } : { status: 'sending' };
  const campaign = await EmailCampaign.findOneAndUpdate(
    { _id: campaignId, ...expected },
    { $set: { status: 'sending', startedAt: new Date() } },
    { new: true },
  ).lean();
  if (!campaign) return;

  let total = 0;
  let skipped = 0;
  for await (const r of recipients(campaign)) {
    if (total % 200 === 0) {
      const { status } = await EmailCampaign.findById(campaignId).select('status').lean();
      if (status === 'cancelled') return; // stopped by an admin
    }
    total += 1;
    const res = await sendEmail({
      to: r.email,
      toType: r.toType,
      toId: r.toId,
      templateKey: campaign.templateKey,
      category: campaign.category,
      campaignId: campaign._id,
      data: r.vars,
      attachments: (campaign.attachments ?? []).map((fileId) => ({ fileId })),
      idempotencyKey: `campaign:${campaign._id}:${r.email.toLowerCase()}`,
    });
    if (res.skipped && res.skipped !== 'duplicate') skipped += 1;
  }

  await EmailCampaign.updateOne(
    { _id: campaignId, status: 'sending' },
    { $set: { status: 'sent', completedAt: new Date(), 'stats.total': total, 'stats.skipped': skipped } },
  );
}

/** Delivery numbers per status for one campaign (live, from the log). */
export async function campaignDelivery(id) {
  const campaign = await findOrFail(id);
  const rows = await EmailLog.aggregate([{ $match: { campaignId: campaign._id } }, { $group: { _id: '$status', n: { $sum: 1 } } }]);
  return Object.fromEntries(rows.map((r) => [r._id, r.n]));
}
