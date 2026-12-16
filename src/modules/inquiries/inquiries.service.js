import env from '../../config/env.js';
import { Inquiry, Subscriber, StaffUser, EmailSuppression } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { badRequest, notFound } from '../../core/errors.js';
import { paginationMeta } from '../../core/http.js';
import { escapeRegex } from '../../core/validators.js';
import { buildWorkbook, safeCell } from '../../lib/excel.js';
import { verify } from '../../lib/signing.js';
import { sendEmail, sendEmailToMany } from '../communication/email.service.js';
import { schoolInfo } from '../settings/settings.service.js';

// ── Inquiries (admin) ───────────────────────────────────────────────────────
function inquiryFilter({ type, status, from, to, q }) {
  const filter = {};
  if (type) filter.type = type;
  if (status) filter.status = status;
  if (from || to) filter.createdAt = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: rx }, { email: rx }, { phone: rx }, { studentName: rx }];
  }
  return filter;
}

async function staffNames(ids) {
  const list = await StaffUser.find({ _id: { $in: ids.filter(Boolean) } }).setOptions({ withDeleted: true }).select('name').lean();
  return new Map(list.map((s) => [String(s._id), { id: s._id, name: s.name }]));
}

async function inquiryDTOs(rows) {
  const names = await staffNames(rows.flatMap((r) => [r.assignedTo, ...(r.notes ?? []).map((n) => n.by)]));
  return rows.map((r) => ({
    id: r._id,
    type: r.type,
    name: r.name,
    email: r.email ?? null,
    phone: r.phone ?? null,
    grade: r.grade ?? null,
    studentName: r.studentName ?? null,
    subject: r.subject ?? null,
    message: r.message ?? '',
    source: r.source ?? null,
    status: r.status,
    assignedTo: r.assignedTo ? names.get(String(r.assignedTo)) ?? null : null,
    notes: (r.notes ?? []).map((n) => ({ text: n.text, at: n.at, by: names.get(String(n.by)) ?? null })),
    createdAt: r.createdAt,
  }));
}

export async function listInquiries({ page, limit, ...query }) {
  const filter = inquiryFilter(query);
  const [rows, total] = await Promise.all([
    Inquiry.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Inquiry.countDocuments(filter),
  ]);
  return { items: await inquiryDTOs(rows), meta: paginationMeta({ page, limit }, total) };
}

async function findInquiry(id) {
  const inquiry = await Inquiry.findById(id);
  if (!inquiry) throw notFound('Inquiry not found');
  return inquiry;
}

export const getInquiry = async (id) => (await inquiryDTOs([(await findInquiry(id)).toObject()]))[0];

export async function updateInquiry(id, data, ctx) {
  const inquiry = await findInquiry(id);
  if (data.assignedTo && !(await StaffUser.exists({ _id: data.assignedTo, status: 'active' }))) {
    throw badRequest('Choose an active staff member', 'STAFF_NOT_FOUND');
  }
  const before = inquiry.toObject();
  inquiry.set({ ...data, updatedBy: ctx.actor.id });
  await inquiry.save();
  await audit(ctx, { action: 'inquiry.update', entity: 'Inquiry', entityId: inquiry._id, before, after: inquiry });
  return getInquiry(id);
}

export async function addInquiryNote(id, { text }, ctx) {
  const inquiry = await findInquiry(id);
  inquiry.notes.push({ text, by: ctx.actor.id });
  if (inquiry.status === 'new') inquiry.status = 'in_progress';
  inquiry.updatedBy = ctx.actor.id;
  await inquiry.save();
  return getInquiry(id);
}

export async function deleteInquiry(id, ctx) {
  const inquiry = await findInquiry(id);
  await inquiry.softDelete(ctx.actor.id);
  await audit(ctx, { action: 'inquiry.delete', entity: 'Inquiry', entityId: inquiry._id });
}

export async function exportInquiries(query) {
  const rows = await Inquiry.find(inquiryFilter(query)).sort({ createdAt: -1 }).limit(50000).lean();
  return buildWorkbook([
    {
      name: 'Inquiries',
      columns: [
        { header: 'Date', key: 'date', width: 20 },
        { header: 'Type', key: 'type' },
        { header: 'Name', key: 'name', width: 25 },
        { header: 'Email', key: 'email', width: 30 },
        { header: 'Phone', key: 'phone' },
        { header: 'Grade', key: 'grade' },
        { header: 'Student', key: 'student', width: 25 },
        { header: 'Message', key: 'message', width: 60 },
        { header: 'Status', key: 'status' },
      ],
      rows: rows.map((r) => ({
        date: r.createdAt,
        type: r.type,
        name: safeCell(r.name),
        email: safeCell(r.email ?? ''),
        phone: safeCell(r.phone ?? ''),
        grade: safeCell(r.grade ?? ''),
        student: safeCell(r.studentName ?? ''),
        message: safeCell(r.message ?? ''),
        status: r.status,
      })),
    },
  ]);
}

// ── Inquiries (public form) ─────────────────────────────────────────────────
export async function submitInquiry(data, ctx) {
  const inquiry = await Inquiry.create({ ...data, ip: ctx.ip });
  const school = await schoolInfo();

  await sendEmailToMany(school.inquiryAlertTo, {
    templateKey: 'inquiry_alert',
    toType: 'staff',
    data: { ...data, adminUrl: `${env.PORTAL_URL}/admin/inquiries/${inquiry._id}` },
    idempotencyKey: `inquiry-alert:${inquiry._id}`,
  });
  if (data.email) {
    await sendEmail({ to: data.email, templateKey: 'inquiry_received', data: { name: data.name }, idempotencyKey: `inquiry-ack:${inquiry._id}` });
  }
  return { id: inquiry._id, message: 'Thank you! We will get back to you soon.' };
}

// ── Newsletter subscribers ──────────────────────────────────────────────────
const subscriberDTO = (s) => ({ id: s._id, email: s.email, name: s.name ?? null, status: s.status, source: s.source ?? null, createdAt: s.createdAt, unsubscribedAt: s.unsubscribedAt ?? null });

function subscriberFilter({ status, q }) {
  const filter = {};
  if (status) filter.status = status;
  if (q) filter.email = new RegExp(escapeRegex(q), 'i');
  return filter;
}

export async function listSubscribers({ page, limit, ...query }) {
  const filter = subscriberFilter(query);
  const [rows, total] = await Promise.all([
    Subscriber.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Subscriber.countDocuments(filter),
  ]);
  return { items: rows.map(subscriberDTO), meta: paginationMeta({ page, limit }, total) };
}

export async function deleteSubscriber(id, ctx) {
  const sub = await Subscriber.findByIdAndDelete(id);
  if (!sub) throw notFound('Subscriber not found');
  await audit(ctx, { action: 'subscriber.delete', entity: 'Subscriber', entityId: sub._id, before: sub });
}

export async function exportSubscribers(query) {
  const rows = await Subscriber.find(subscriberFilter(query)).sort({ createdAt: -1 }).limit(100000).lean();
  return buildWorkbook([
    {
      name: 'Subscribers',
      columns: [
        { header: 'Email', key: 'email', width: 35 },
        { header: 'Name', key: 'name', width: 25 },
        { header: 'Status', key: 'status' },
        { header: 'Source', key: 'source' },
        { header: 'Subscribed on', key: 'createdAt', width: 20 },
      ],
      rows: rows.map((s) => ({ ...s, email: safeCell(s.email), name: safeCell(s.name ?? ''), source: safeCell(s.source ?? '') })),
    },
  ]);
}

/** Public: subscribe (or re-subscribe). Always the same answer. */
export async function subscribe({ email, name, source }) {
  await Subscriber.updateOne(
    { email },
    { $set: { status: 'subscribed', ...(name ? { name } : {}), ...(source ? { source } : {}) }, $unset: { unsubscribedAt: 1 } },
    { upsert: true },
  );
  // Someone who unsubscribed earlier and now subscribes again wants announcements back.
  await EmailSuppression.deleteOne({ email, reason: 'unsubscribe' });
  return { message: 'Thank you for subscribing!' };
}

/**
 * Public: one-click unsubscribe from the link in every announcement email.
 * Stops announcements (not transactional mail like OTPs or results) for that address.
 */
export async function unsubscribe(token) {
  const payload = verify('unsubscribe', token);
  if (!payload?.e) throw badRequest('This unsubscribe link is not valid', 'INVALID_LINK');
  const email = payload.e;
  await Subscriber.updateOne({ email }, { $set: { status: 'unsubscribed', unsubscribedAt: new Date() } });
  await EmailSuppression.updateOne(
    { email },
    { $setOnInsert: { email, reason: 'unsubscribe', scope: 'announcement', detail: 'Unsubscribe link' } },
    { upsert: true },
  );
  return { message: 'You have been unsubscribed from announcements.', email };
}
