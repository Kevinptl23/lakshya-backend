import env from '../../config/env.js';
import { Alumni, AlumniEvent, AlumniEventRegistration, AlumniStory, AlumniSupportInterest, Student, UploadedFile } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { createCrud } from '../../core/crud.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';
import { paginationMeta } from '../../core/http.js';
import { escapeRegex } from '../../core/validators.js';
import { cleanRichText } from '../../lib/html.js';
import { uniqueSlug } from '../../lib/slug.js';
import { buildWorkbook, safeCell } from '../../lib/excel.js';
import { revokeSessions } from '../auth/auth.service.js';
import { sendEmail } from '../communication/email.service.js';
import { assertPublicFiles, fileUrlMap, privateFileUrl } from '../media/file.service.js';
import { storyDTOs } from './story.dto.js';

// ── Admin: alumni accounts ──────────────────────────────────────────────────
export const alumniDTO = (a) => ({
  id: a._id,
  name: a.name,
  email: a.email,
  phone: a.phone ?? null,
  batchYear: a.batchYear,
  lastClass: a.lastClass ?? null,
  city: a.city ?? null,
  country: a.country ?? null,
  profession: a.profession ?? null,
  organization: a.organization ?? null,
  linkedin: a.linkedin ?? null,
  achievements: a.achievements ?? '',
  bio: a.bio ?? '',
  hasPhoto: Boolean(a.photoFileId),
  privacy: a.privacy,
  interests: a.interests,
  studentId: a.studentId ?? null,
  emailVerified: a.emailVerified,
  status: a.status,
  approvedAt: a.approvedAt ?? null,
  rejectionReason: a.rejectionReason ?? null,
  createdAt: a.createdAt,
});

function alumniFilter({ status, batchYear, q }) {
  const filter = {};
  if (status) filter.status = status;
  if (batchYear) filter.batchYear = batchYear;
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: rx }, { email: rx }, { organization: rx }, { city: rx }];
  }
  return filter;
}

export async function listAlumni({ page, limit, ...query }) {
  const filter = alumniFilter(query);
  const [rows, total] = await Promise.all([
    Alumni.find(filter).select('-auth').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Alumni.countDocuments(filter),
  ]);
  return { items: rows.map(alumniDTO), meta: paginationMeta({ page, limit }, total) };
}

async function findAlumni(id) {
  const alumni = await Alumni.findById(id).select('-auth.passwordHash');
  if (!alumni) throw notFound('Alumni not found');
  return alumni;
}

export const getAlumni = async (id) => alumniDTO((await findAlumni(id)).toObject());

export async function updateAlumni(id, data, ctx) {
  const alumni = await findAlumni(id);
  if (data.studentId && !(await Student.exists({ _id: data.studentId }).setOptions({ withDeleted: true }))) throw badRequest('Student not found', 'STUDENT_NOT_FOUND');
  const before = alumni.toObject();
  alumni.set({ ...data, phone: data.phone === null ? undefined : data.phone ?? alumni.phone, updatedBy: ctx.actor.id });
  await alumni.save();
  if (data.status === 'blocked') await revokeSessions({ id: alumni._id, type: 'alumni' });
  await audit(ctx, { action: 'alumni.update', entity: 'Alumni', entityId: alumni._id, before, after: alumni });
  return getAlumni(id);
}

export async function approveAlumni(id, ctx) {
  const alumni = await findAlumni(id);
  if (!['pending', 'rejected'].includes(alumni.status)) throw conflict(`This account is already ${alumni.status}`, 'INVALID_TRANSITION');
  if (!alumni.emailVerified) throw badRequest('The email address is not verified yet', 'EMAIL_NOT_VERIFIED');
  alumni.set({ status: 'approved', approvedBy: ctx.actor.id, approvedAt: new Date(), rejectionReason: undefined, updatedBy: ctx.actor.id });
  await alumni.save();
  await sendEmail({
    to: alumni.email,
    templateKey: 'alumni_approved',
    toType: 'alumni',
    toId: alumni._id,
    data: { name: alumni.name, loginUrl: `${env.APP_URL}/alumni/login` },
    idempotencyKey: `alumni-approved:${alumni._id}`,
  });
  await audit(ctx, { action: 'alumni.approve', entity: 'Alumni', entityId: alumni._id });
  return getAlumni(id);
}

export async function rejectAlumni(id, { reason }, ctx) {
  const alumni = await findAlumni(id);
  if (alumni.status !== 'pending') throw conflict(`This account is ${alumni.status}`, 'INVALID_TRANSITION');
  alumni.set({ status: 'rejected', rejectionReason: reason, updatedBy: ctx.actor.id });
  await alumni.save();
  await sendEmail({ to: alumni.email, templateKey: 'alumni_rejected', toType: 'alumni', toId: alumni._id, data: { name: alumni.name, reason }, idempotencyKey: `alumni-rejected:${alumni._id}` });
  await audit(ctx, { action: 'alumni.reject', entity: 'Alumni', entityId: alumni._id, meta: { reason } });
  return getAlumni(id);
}

export async function deleteAlumni(id, ctx) {
  const alumni = await findAlumni(id);
  await alumni.softDelete(ctx.actor.id);
  await revokeSessions({ id: alumni._id, type: 'alumni' });
  await audit(ctx, { action: 'alumni.delete', entity: 'Alumni', entityId: alumni._id });
}

export async function photoUrl(id, { directoryOnly = false } = {}) {
  const alumni = await Alumni.findOne({ _id: id, ...(directoryOnly ? { status: 'approved', 'privacy.inDirectory': true } : {}) }).lean();
  const file = alumni?.photoFileId && (await UploadedFile.findById(alumni.photoFileId).lean());
  if (!file) throw notFound('No photo', 'NO_PHOTO');
  return privateFileUrl(file);
}

export async function exportAlumni({ status, batch }) {
  const rows = await Alumni.find(alumniFilter({ status, batchYear: batch })).select('-auth').sort({ batchYear: 1, name: 1 }).limit(50000).lean();
  return buildWorkbook([
    {
      name: batch ? `Batch ${batch}` : 'Alumni',
      columns: [
        { header: 'Name', key: 'name', width: 25 },
        { header: 'Batch', key: 'batchYear', width: 8 },
        { header: 'Email', key: 'email', width: 30 },
        { header: 'Phone', key: 'phone' },
        { header: 'City', key: 'city' },
        { header: 'Profession', key: 'profession', width: 20 },
        { header: 'Organization', key: 'organization', width: 25 },
        { header: 'Mentorship', key: 'mentorship' },
        { header: 'Donation', key: 'donation' },
        { header: 'Status', key: 'status' },
      ],
      rows: rows.map((a) => ({
        name: safeCell(a.name),
        batchYear: a.batchYear,
        email: safeCell(a.email),
        phone: safeCell(a.phone ?? ''),
        city: safeCell(a.city ?? ''),
        profession: safeCell(a.profession ?? ''),
        organization: safeCell(a.organization ?? ''),
        mentorship: a.interests?.mentorship ? 'Yes' : '',
        donation: a.interests?.donation ? 'Yes' : '',
        status: a.status,
      })),
    },
  ]);
}

// ── Admin: alumni events ────────────────────────────────────────────────────
export async function eventDTOs(events) {
  const files = await fileUrlMap(events.map((e) => e.coverImage));
  return events.map((e) => ({
    id: e._id,
    title: e.title,
    description: e.description ?? '',
    startAt: e.startAt,
    endAt: e.endAt ?? null,
    venue: e.venue ?? null,
    onlineLink: e.onlineLink ?? null,
    coverImage: e.coverImage ? files.get(String(e.coverImage)) ?? null : null,
    capacity: e.capacity ?? null,
    registeredCount: e.registeredCount,
    registrationOpen: e.registrationOpen,
    batchYears: e.batchYears ?? [],
    status: e.status,
  }));
}

export const events = createCrud({
  Model: AlumniEvent,
  name: 'alumni_event',
  label: 'Event',
  cacheTags: [],
  hooks: {
    toDTOs: eventDTOs,
    async beforeSave(data) {
      await assertPublicFiles([data.coverImage]);
      return { ...data, ...(data.description !== undefined ? { description: cleanRichText(data.description) } : {}) };
    },
  },
});

export async function eventRegistrations(eventId) {
  await events.findOrFail(eventId);
  const regs = await AlumniEventRegistration.find({ eventId }).sort({ createdAt: 1 }).lean();
  const people = new Map((await Alumni.find({ _id: { $in: regs.map((r) => r.alumniId) } }).select('name email phone batchYear').lean()).map((a) => [String(a._id), a]));
  return regs.map((r) => {
    const a = people.get(String(r.alumniId));
    return { id: r._id, alumni: a ? { id: a._id, name: a.name, email: a.email, phone: a.phone ?? null, batchYear: a.batchYear } : null, guests: r.guests, note: r.note ?? null, status: r.status, at: r.createdAt };
  });
}

// ── Admin: spotlight stories ────────────────────────────────────────────────
export const stories = createCrud({
  Model: AlumniStory,
  name: 'alumni_story',
  label: 'Story',
  hooks: {
    toDTOs: storyDTOs,
    async beforeSave(data, existing) {
      await assertPublicFiles([data.image]);
      if (data.alumniId && !(await Alumni.exists({ _id: data.alumniId }))) throw badRequest('Alumni not found', 'ALUMNI_NOT_FOUND');
      const out = { ...data };
      if (data.body !== undefined) out.body = cleanRichText(data.body);
      if (!existing || data.slug) out.slug = await uniqueSlug(AlumniStory, data.slug ?? data.title, { excludeId: existing?._id });
      if (data.status === 'published' && existing?.status !== 'published') out.publishedAt = new Date();
      return out;
    },
  },
});

// ── Admin: donation / mentorship interest ───────────────────────────────────
export async function pledgeDTOs(rows) {
  const people = new Map((await Alumni.find({ _id: { $in: rows.map((r) => r.alumniId) } }).select('name email phone batchYear').lean()).map((a) => [String(a._id), a]));
  return rows.map((p) => {
    const a = people.get(String(p.alumniId));
    return {
      id: p._id,
      alumni: a ? { id: a._id, name: a.name, email: a.email, phone: a.phone ?? null, batchYear: a.batchYear } : null,
      type: p.type,
      message: p.message ?? '',
      amountRange: p.amountRange ?? null,
      areas: p.areas ?? [],
      availability: p.availability ?? null,
      status: p.status,
      staffNote: p.staffNote ?? null,
      createdAt: p.createdAt,
    };
  });
}

export async function listPledges({ page, limit, type, status }) {
  const filter = { ...(type ? { type } : {}), ...(status ? { status } : {}) };
  const [rows, total] = await Promise.all([
    AlumniSupportInterest.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    AlumniSupportInterest.countDocuments(filter),
  ]);
  return { items: await pledgeDTOs(rows), meta: paginationMeta({ page, limit }, total) };
}

export async function updatePledge(id, data, ctx) {
  const pledge = await AlumniSupportInterest.findById(id);
  if (!pledge) throw notFound('Not found');
  pledge.set({ ...data, updatedBy: ctx.actor.id });
  await pledge.save();
  await audit(ctx, { action: 'alumni_pledge.update', entity: 'AlumniSupportInterest', entityId: pledge._id, meta: data });
  return (await pledgeDTOs([pledge.toObject()]))[0];
}

