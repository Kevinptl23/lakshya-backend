import { Post, CalendarEvent, TeamMember, PublicDisclosure } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { invalidate } from '../../core/cache.js';
import { createCrud } from '../../core/crud.js';
import { badRequest } from '../../core/errors.js';
import { escapeRegex } from '../../core/validators.js';
import { cleanRichText } from '../../lib/html.js';
import { uniqueSlug } from '../../lib/slug.js';
import { assertPublicFiles, fileUrlMap } from '../media/file.service.js';

// ── Posts ───────────────────────────────────────────────────────────────────
export async function postDTOs(posts) {
  const files = await fileUrlMap(posts.flatMap((p) => [p.coverImage, p.seo?.ogImage, ...(p.attachments ?? [])]));
  const file = (id) => (id ? files.get(String(id)) ?? null : null);
  return posts.map((p) => ({
    id: p._id,
    type: p.type,
    title: p.title,
    slug: p.slug,
    excerpt: p.excerpt ?? '',
    body: p.body ?? '',
    coverImage: file(p.coverImage),
    category: p.category ?? null,
    year: p.year ?? null,
    tags: p.tags ?? [],
    attachments: (p.attachments ?? []).map(file).filter(Boolean),
    link: p.link ?? null,
    seo: { ...(p.seo ?? {}), ogImage: file(p.seo?.ogImage) },
    status: p.status,
    publishedAt: p.publishedAt ?? null,
    pinned: p.pinned,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  }));
}

export const posts = createCrud({
  Model: Post,
  name: 'post',
  label: 'Post',
  hooks: {
    toDTOs: postDTOs,
    async beforeSave(data, existing) {
      await assertPublicFiles([data.coverImage, data.seo?.ogImage, ...(data.attachments ?? [])]);
      const out = { ...data };
      if (data.body !== undefined) out.body = cleanRichText(data.body);
      const type = existing?.type ?? data.type;
      if (!existing || data.slug) {
        out.slug = await uniqueSlug(Post, data.slug ?? data.title, { filter: { type }, excludeId: existing?._id });
      }
      // year defaults to the publish year (used by the achievements filter)
      const becomesPublished = data.status === 'published' && existing?.status !== 'published';
      if (becomesPublished && !data.publishedAt && !existing?.publishedAt) out.publishedAt = new Date();
      if (!existing && !data.year) out.year = (data.publishedAt ?? new Date()).getFullYear();
      return out;
    },
  },
});

export function listPosts({ page, limit, type, status, year, category, q }) {
  const filter = {};
  if (type) filter.type = type;
  if (status) filter.status = status;
  if (year) filter.year = year;
  if (category) filter.category = category;
  if (q) filter.title = new RegExp(escapeRegex(q), 'i');
  return posts.list({ filter, sort: { pinned: -1, publishedAt: -1, createdAt: -1 }, page, limit });
}

export async function setPostStatus(id, status, ctx) {
  const post = await posts.findOrFail(id);
  if (post.status !== status) {
    post.status = status;
    if (status === 'published' && !post.publishedAt) post.publishedAt = new Date();
    post.updatedBy = ctx.actor.id;
    await post.save();
    await invalidate('cms');
    await audit(ctx, { action: `post.${status === 'published' ? 'publish' : 'unpublish'}`, entity: 'Post', entityId: post._id });
  }
  return posts.get(id);
}

// ── Calendar events ─────────────────────────────────────────────────────────
export async function eventDTOs(events) {
  const files = await fileUrlMap(events.map((e) => e.coverImage));
  return events.map((e) => ({
    id: e._id,
    title: e.title,
    description: e.description ?? '',
    startAt: e.startAt,
    endAt: e.endAt,
    allDay: e.allDay,
    category: e.category,
    location: e.location ?? null,
    coverImage: e.coverImage ? files.get(String(e.coverImage)) ?? null : null,
    isHighlight: e.isHighlight,
    audience: e.audience,
    status: e.status,
  }));
}

export const events = createCrud({
  Model: CalendarEvent,
  name: 'event',
  label: 'Event',
  hooks: {
    toDTOs: eventDTOs,
    async beforeSave(data, existing) {
      await assertPublicFiles([data.coverImage]);
      // Check the final dates when only one of them changes
      const startAt = data.startAt ?? existing?.startAt;
      const endAt = data.endAt ?? existing?.endAt;
      if (startAt && endAt && endAt < startAt) throw badRequest('End must be on or after the start', 'INVALID_DATES');
      return data;
    },
  },
});

/** Events overlapping a time range (calendar month view). */
export const overlapFilter = (from, to) => ({
  ...(to ? { startAt: { $lte: to } } : {}),
  ...(from ? { endAt: { $gte: from } } : {}),
});

export function listEvents({ page, limit, from, to, category, audience }) {
  const filter = overlapFilter(from, to);
  if (category) filter.category = category;
  if (audience) filter.audience = audience;
  return events.list({ filter, sort: { startAt: 1 }, page, limit });
}

// ── People ──────────────────────────────────────────────────────────────────
export async function personDTOs(people) {
  const files = await fileUrlMap(people.map((p) => p.photoFileId));
  return people.map((p) => ({
    id: p._id,
    type: p.type,
    name: p.name,
    designation: p.designation ?? '',
    department: p.department ?? '',
    qualification: p.qualification ?? '',
    experience: p.experience ?? '',
    photo: p.photoFileId ? files.get(String(p.photoFileId)) ?? null : null,
    bio: p.bio ?? '',
    message: p.message ?? '',
    order: p.order,
    active: p.active,
  }));
}

export const people = createCrud({
  Model: TeamMember,
  name: 'person',
  label: 'Person',
  hooks: {
    toDTOs: personDTOs,
    async beforeSave(data) {
      await assertPublicFiles([data.photoFileId]);
      return { ...data, ...(data.message !== undefined ? { message: cleanRichText(data.message) } : {}) };
    },
  },
});

export function listPeople({ type, active }) {
  const filter = {};
  if (type) filter.type = type;
  if (active !== undefined) filter.active = active;
  return people.list({ filter, sort: { type: 1, order: 1, name: 1 } });
}

// ── Public disclosures ──────────────────────────────────────────────────────
export async function disclosureDTOs(rows) {
  const files = await fileUrlMap(rows.map((d) => d.fileId));
  return rows.map((d) => ({
    id: d._id,
    section: d.section,
    title: d.title,
    value: d.value ?? null,
    file: d.fileId ? files.get(String(d.fileId)) ?? null : null,
    order: d.order,
    active: d.active,
  }));
}

export const disclosures = createCrud({
  Model: PublicDisclosure,
  name: 'disclosure',
  label: 'Disclosure',
  hooks: {
    toDTOs: disclosureDTOs,
    async beforeSave(data) {
      await assertPublicFiles([data.fileId]);
      return data;
    },
  },
});
