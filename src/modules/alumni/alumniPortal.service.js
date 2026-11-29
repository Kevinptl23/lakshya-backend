import { Alumni, AlumniEvent, AlumniEventRegistration, AlumniStory, AlumniSupportInterest, GalleryAlbum, GalleryItem, Post, UploadedFile } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';
import { paginationMeta } from '../../core/http.js';
import { escapeRegex } from '../../core/validators.js';
import { formatDateTime } from '../../lib/time.js';
import { sendEmail } from '../communication/email.service.js';
import { saveUploadedFile, privateFileUrl } from '../media/file.service.js';
import { albumDTOs, itemDTOs } from '../media/media.service.js';
import { postDTOs } from '../content/content.service.js';
import { timezone } from '../settings/settings.service.js';
import { alumniDTO, eventDTOs, pledgeDTOs } from './alumni.service.js';
import { storyDTOs } from './story.dto.js';

/** The alumni portal. Every function works on the logged-in alumni (ctx.actor.id). */
async function me(ctx) {
  const alumni = await Alumni.findById(ctx.actor.id).select('-auth');
  if (!alumni) throw notFound('Account not found', 'ACCOUNT_NOT_FOUND');
  return alumni;
}

// ── Profile ─────────────────────────────────────────────────────────────────
export const getProfile = async (ctx) => {
  const alumni = (await me(ctx)).toObject();
  const { status, studentId, rejectionReason, ...profile } = alumniDTO(alumni);
  return { ...profile, announcements: alumni.communicationPrefs?.announcements ?? true };
};

export async function updateProfile(ctx, { privacy, interests, announcements, ...fields }) {
  const alumni = await me(ctx);
  for (const [key, value] of Object.entries(fields)) alumni.set(key, value === null ? undefined : value);
  if (privacy) alumni.set('privacy', { ...alumni.toObject().privacy, ...privacy });
  if (interests) alumni.set('interests', { ...alumni.toObject().interests, ...interests });
  if (announcements !== undefined) alumni.set('communicationPrefs.announcements', announcements);
  await alumni.save();
  return getProfile(ctx);
}

export async function setPhoto(ctx, file) {
  const alumni = await me(ctx);
  const saved = await saveUploadedFile(file, { visibility: 'private', folder: 'alumni', owner: { type: 'Alumni', id: alumni._id }, uploadedBy: { id: alumni._id, type: 'alumni' } });
  if (alumni.photoFileId) await UploadedFile.updateOne({ _id: alumni.photoFileId }, { $set: { deletedAt: new Date() } });
  alumni.photoFileId = saved._id;
  await alumni.save();
  return privateFileUrl(saved);
}

// ── Directory (privacy respected) ───────────────────────────────────────────
function directoryEntry(a) {
  return {
    id: a._id,
    name: a.name,
    batchYear: a.batchYear,
    lastClass: a.lastClass ?? null,
    profession: a.profession ?? null,
    organization: a.organization ?? null,
    linkedin: a.linkedin ?? null,
    bio: a.bio ?? '',
    achievements: a.achievements ?? '',
    hasPhoto: Boolean(a.photoFileId),
    city: a.privacy?.showCity ? a.city ?? null : null,
    country: a.privacy?.showCity ? a.country ?? null : null,
    email: a.privacy?.showEmail ? a.email : null,
    phone: a.privacy?.showPhone ? a.phone ?? null : null,
  };
}

const DIRECTORY_FIELDS = 'name batchYear lastClass profession organization linkedin bio achievements photoFileId city country email phone privacy';
const listed = { status: 'approved', 'privacy.inDirectory': true };

export async function directory({ page, limit, batch, city, profession, q }) {
  const filter = { ...listed };
  if (batch) filter.batchYear = batch;
  // City is only searchable for people who show it
  if (city) Object.assign(filter, { city: new RegExp(`^${escapeRegex(city)}`, 'i'), 'privacy.showCity': true });
  if (profession) filter.profession = new RegExp(escapeRegex(profession), 'i');
  if (q) filter.$text = { $search: q };
  const [rows, total] = await Promise.all([
    Alumni.find(filter).select(DIRECTORY_FIELDS).sort(q ? { score: { $meta: 'textScore' } } : { batchYear: -1, name: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    Alumni.countDocuments(filter),
  ]);
  return { items: rows.map(directoryEntry), meta: paginationMeta({ page, limit }, total) };
}

export async function directoryProfile(id) {
  const a = await Alumni.findOne({ _id: id, ...listed }).select(DIRECTORY_FIELDS).lean();
  if (!a) throw notFound('Not found in the directory');
  return directoryEntry(a);
}

// ── Content for alumni ──────────────────────────────────────────────────────
export async function news() {
  return postDTOs(await Post.find({ type: 'news', status: 'published', tags: 'alumni' }).select('-body').sort({ publishedAt: -1 }).limit(30).lean());
}

export async function stories() {
  return storyDTOs(await AlumniStory.find({ status: 'published' }).sort({ featured: -1, publishedAt: -1 }).limit(50).lean());
}

export async function gallery() {
  return albumDTOs(await GalleryAlbum.find({ status: 'published', forAlumni: true }).sort({ eventDate: -1 }).limit(50).lean());
}

export async function galleryAlbum(slug) {
  const album = await GalleryAlbum.findOne({ slug, status: 'published', forAlumni: true }).lean();
  if (!album) throw notFound('Album not found');
  return { ...(await albumDTOs([album]))[0], items: await itemDTOs(await GalleryItem.find({ albumId: album._id }).sort({ order: 1 }).lean()) };
}

// ── Events ──────────────────────────────────────────────────────────────────
const forMyBatch = (batchYear) => ({ $or: [{ batchYears: { $size: 0 } }, { batchYears: batchYear }] });

export async function listEvents(ctx) {
  const alumni = await me(ctx);
  const rows = await AlumniEvent.find({ status: 'published', ...forMyBatch(alumni.batchYear) }).sort({ startAt: -1 }).limit(50).lean();
  const mine = new Map((await AlumniEventRegistration.find({ alumniId: alumni._id, eventId: { $in: rows.map((e) => e._id) } }).lean()).map((r) => [String(r.eventId), r]));
  return (await eventDTOs(rows)).map((e) => ({ ...e, myRegistration: mine.has(String(e.id)) ? { status: mine.get(String(e.id)).status, guests: mine.get(String(e.id)).guests } : null }));
}

/**
 * Seats are taken with one atomic update that only succeeds while there is room,
 * so two people can never take the last seat at the same time.
 */
export async function register(ctx, eventId, { guests, note }) {
  const alumni = await me(ctx);
  const seats = 1 + guests;
  const existing = await AlumniEventRegistration.findOne({ eventId, alumniId: alumni._id });
  if (existing?.status === 'registered') throw conflict('You are already registered', 'ALREADY_REGISTERED');

  const event = await AlumniEvent.findOneAndUpdate(
    {
      _id: eventId,
      status: 'published',
      registrationOpen: true,
      startAt: { $gt: new Date() },
      ...forMyBatch(alumni.batchYear),
      $expr: { $or: [{ $eq: [{ $ifNull: ['$capacity', null] }, null] }, { $lte: [{ $add: ['$registeredCount', seats] }, '$capacity'] }] },
    },
    { $inc: { registeredCount: seats } },
    { new: true },
  ).lean();
  if (!event) {
    const exists = await AlumniEvent.findOne({ _id: eventId, status: 'published' }).lean();
    if (!exists) throw notFound('Event not found');
    throw conflict(exists.registrationOpen && exists.startAt > new Date() ? 'Sorry, the event is full' : 'Registration is closed', 'REGISTRATION_CLOSED');
  }

  if (existing) {
    existing.set({ status: 'registered', guests, note });
    await existing.save();
  } else {
    await AlumniEventRegistration.create({ eventId, alumniId: alumni._id, guests, note });
  }
  await sendEmail({
    to: alumni.email,
    templateKey: 'alumni_event_registered',
    toType: 'alumni',
    toId: alumni._id,
    data: { name: alumni.name, eventTitle: event.title, when: formatDateTime(event.startAt, await timezone()), venue: event.venue },
  });
  await audit(ctx, { action: 'alumni_event.register', entity: 'AlumniEvent', entityId: event._id, meta: { guests } });
  return { message: 'You are registered', registeredCount: event.registeredCount };
}

export async function unregister(ctx, eventId) {
  const reg = await AlumniEventRegistration.findOneAndUpdate(
    { eventId, alumniId: ctx.actor.id, status: 'registered' },
    { $set: { status: 'cancelled' } },
  ).lean();
  if (!reg) throw notFound('You are not registered for this event');
  await AlumniEvent.updateOne({ _id: eventId }, { $inc: { registeredCount: -(1 + reg.guests) } });
  return { message: 'Registration cancelled' };
}

// ── Donation / mentorship interest ──────────────────────────────────────────
export async function createPledge(ctx, data) {
  if (data.type === 'mentorship' && !data.areas?.length) throw badRequest('Tell us in which areas you can mentor', 'AREAS_REQUIRED');
  const pledge = await AlumniSupportInterest.create({ ...data, alumniId: ctx.actor.id });
  await Alumni.updateOne({ _id: ctx.actor.id }, { $set: { [`interests.${data.type}`]: true } });
  return (await pledgeDTOs([pledge.toObject()]))[0];
}

export async function myPledges(ctx) {
  return (await pledgeDTOs(await AlumniSupportInterest.find({ alumniId: ctx.actor.id }).sort({ createdAt: -1 }).lean())).map(({ staffNote, alumni, ...p }) => p);
}
