import { UploadedFile, GalleryAlbum, GalleryItem } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { invalidate } from '../../core/cache.js';
import { createCrud } from '../../core/crud.js';
import { badRequest, notFound } from '../../core/errors.js';
import { paginationMeta } from '../../core/http.js';
import { escapeRegex } from '../../core/validators.js';
import { uniqueSlug } from '../../lib/slug.js';
import { saveUploadedFile, publicFileDTO, fileUrlMap, assertPublicFiles } from './file.service.js';

const TAG = 'cms';

// ── Uploads + media library ─────────────────────────────────────────────────
export async function uploadPublicFile(file, { folder }, ctx) {
  const doc = await saveUploadedFile(file, {
    visibility: 'public',
    folder,
    uploadedBy: { id: ctx.actor.id, type: 'staff' },
  });
  await audit(ctx, { action: 'file.upload', entity: 'UploadedFile', entityId: doc._id, meta: { folder, size: doc.size } });
  return publicFileDTO(doc);
}

export async function listMedia({ page, limit, type, q }) {
  const filter = { visibility: 'public' };
  if (type === 'image') filter.mime = /^image\//;
  if (type === 'document') filter.mime = 'application/pdf';
  if (q) filter.originalName = new RegExp(escapeRegex(q), 'i');
  const [files, total] = await Promise.all([
    UploadedFile.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    UploadedFile.countDocuments(filter),
  ]);
  return { items: files.map((f) => ({ ...publicFileDTO(f), createdAt: f.createdAt })), meta: paginationMeta({ page, limit }, total) };
}

/** Soft delete: pages already using the file keep working until it is cleaned up later. */
export async function deleteMedia(id, ctx) {
  const file = await UploadedFile.findOne({ _id: id, visibility: 'public' });
  if (!file) throw notFound('File not found');
  await file.softDelete();
  await invalidate(TAG);
  await audit(ctx, { action: 'file.delete', entity: 'UploadedFile', entityId: file._id });
}

// ── Albums ──────────────────────────────────────────────────────────────────
export async function albumDTOs(albums) {
  const covers = await fileUrlMap(albums.map((a) => a.coverFileId));
  return albums.map((a) => ({
    id: a._id,
    title: a.title,
    slug: a.slug,
    description: a.description ?? '',
    year: a.year,
    eventDate: a.eventDate ?? null,
    cover: covers.get(String(a.coverFileId)) ?? null,
    mediaCount: a.mediaCount,
    forAlumni: a.forAlumni,
    status: a.status,
    order: a.order,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  }));
}

export const albums = createCrud({
  Model: GalleryAlbum,
  name: 'album',
  label: 'Album',
  hooks: {
    toDTOs: albumDTOs,
    async beforeSave(data, existing) {
      if (data.coverFileId) await assertPublicFiles([data.coverFileId]);
      // The slug is made once from the title; it only changes when edited directly (keeps links stable).
      if (!existing) return { ...data, slug: await uniqueSlug(GalleryAlbum, data.slug ?? data.title) };
      if (data.slug) return { ...data, slug: await uniqueSlug(GalleryAlbum, data.slug, { excludeId: existing._id }) };
      return data;
    },
    async beforeDelete(album) {
      await GalleryItem.updateMany({ albumId: album._id }, { $set: { deletedAt: new Date() } });
    },
  },
});

export function listAlbums({ page, limit, year, status, q }) {
  const filter = {};
  if (year) filter.year = year;
  if (status) filter.status = status;
  if (q) filter.title = new RegExp(escapeRegex(q), 'i');
  return albums.list({ filter, sort: { year: -1, order: 1, eventDate: -1 }, page, limit });
}

// ── Album photos ────────────────────────────────────────────────────────────
export async function itemDTOs(items) {
  const files = await fileUrlMap(items.map((i) => i.fileId));
  return items.map((i) => ({
    id: i._id,
    type: i.type,
    albumId: i.albumId ?? null,
    file: i.fileId ? files.get(String(i.fileId)) ?? null : null,
    youtubeId: i.youtubeId ?? null,
    title: i.title ?? '',
    caption: i.caption ?? '',
    order: i.order,
  }));
}

const refreshCount = async (albumId) =>
  GalleryAlbum.updateOne({ _id: albumId }, { $set: { mediaCount: await GalleryItem.countDocuments({ albumId }) } });

export async function listAlbumItems(albumId) {
  await albums.findOrFail(albumId);
  return itemDTOs(await GalleryItem.find({ albumId }).sort({ order: 1, createdAt: 1 }).lean());
}

export async function addAlbumPhotos(albumId, { fileIds }, ctx) {
  const album = await albums.findOrFail(albumId);
  const files = await UploadedFile.find({ _id: { $in: fileIds }, visibility: 'public', mime: /^image\// }).select('_id').lean();
  if (files.length !== new Set(fileIds).size) throw badRequest('Only uploaded public images can be added', 'FILE_NOT_FOUND');

  const last = await GalleryItem.findOne({ albumId }).sort({ order: -1 }).select('order').lean();
  let next = (last?.order ?? 0) + 1;
  const created = await GalleryItem.insertMany(
    fileIds.map((fileId) => ({ albumId, type: 'image', fileId, order: next++, createdBy: ctx.actor.id, updatedBy: ctx.actor.id })),
  );
  await refreshCount(albumId);
  if (!album.coverFileId) await GalleryAlbum.updateOne({ _id: albumId }, { $set: { coverFileId: fileIds[0] } });

  await invalidate(TAG);
  await audit(ctx, { action: 'album.add_photos', entity: 'GalleryAlbum', entityId: album._id, meta: { count: created.length } });
  return listAlbumItems(albumId);
}

async function findItem(albumId, itemId) {
  const item = await GalleryItem.findOne({ _id: itemId, albumId });
  if (!item) throw notFound('Photo not found in this album');
  return item;
}

export async function updateAlbumItem(albumId, itemId, data, ctx) {
  const item = await findItem(albumId, itemId);
  item.set({ ...data, updatedBy: ctx.actor.id });
  await item.save();
  await invalidate(TAG);
  return (await itemDTOs([item.toObject()]))[0];
}

export async function removeAlbumItem(albumId, itemId, ctx) {
  const item = await findItem(albumId, itemId);
  await item.softDelete(ctx.actor.id);
  await refreshCount(albumId);
  await invalidate(TAG);
  await audit(ctx, { action: 'album.remove_photo', entity: 'GalleryItem', entityId: item._id });
}

export async function reorderAlbumItems(albumId, { ids }, ctx) {
  await albums.findOrFail(albumId);
  const count = await GalleryItem.countDocuments({ albumId, _id: { $in: ids } });
  if (count !== ids.length) throw badRequest('Send only photos of this album', 'INVALID_ORDER');
  await GalleryItem.bulkWrite(ids.map((id, i) => ({ updateOne: { filter: { _id: id, albumId }, update: { $set: { order: i + 1, updatedBy: ctx.actor.id } } } })));
  await invalidate(TAG);
  return listAlbumItems(albumId);
}

// ── Videos (YouTube, standalone or inside an album) ─────────────────────────
export const videos = createCrud({
  Model: GalleryItem,
  name: 'video',
  label: 'Video',
  hooks: {
    toDTOs: itemDTOs,
    async beforeSave({ youtube, ...data }, existing) {
      if (data.albumId) await albums.findOrFail(data.albumId);
      return { ...data, ...(youtube ? { youtubeId: youtube } : {}), ...(existing ? {} : { type: 'video' }) };
    },
  },
});

export const listVideos = ({ page, limit }) => videos.list({ filter: { type: 'video' }, sort: { order: 1, createdAt: -1 }, page, limit });

/** Make sure an id given to the video routes is really a video (not an album photo). */
export async function assertVideo(id) {
  if (!(await GalleryItem.exists({ _id: id, type: 'video' }))) throw notFound('Video not found');
}
