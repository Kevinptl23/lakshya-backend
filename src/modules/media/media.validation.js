import { z } from 'zod';
import { PUBLISH_STATUS } from '../../models/constants.js';
import { objectId, objectIdList, paginationQuery, nonEmpty, slug, isoDate, shortText, longText, order } from '../../core/validators.js';

export const UPLOAD_FOLDERS = ['media', 'gallery', 'posts', 'pages', 'people', 'banners', 'documents', 'careers', 'settings', 'email'];

export const uploadBody = z.object({ folder: z.enum(UPLOAD_FOLDERS).default('media') }).strict();

export const listMediaQuery = paginationQuery
  .extend({ type: z.enum(['image', 'document']).optional(), q: shortText(100).optional() })
  .strict();

// ── Albums ──
const albumFields = {
  title: shortText(150).min(1, 'Title is required'),
  slug: slug.optional(), // made from the title when empty
  description: longText(5000).optional(),
  year: z.number().int().min(1950).max(2100),
  eventDate: isoDate.nullable().optional(),
  coverFileId: objectId.nullable().optional(),
  forAlumni: z.boolean().optional(),
  status: z.enum(PUBLISH_STATUS).optional(),
  order: order.optional(),
};
export const createAlbumSchema = z.object(albumFields).strict();
export const updateAlbumSchema = nonEmpty(z.object(albumFields).partial().strict());

export const listAlbumsQuery = paginationQuery
  .extend({ year: z.coerce.number().int().optional(), status: z.enum(PUBLISH_STATUS).optional(), q: shortText(100).optional() })
  .strict();

// ── Album photos ──
export const addItemsSchema = z.object({ fileIds: objectIdList(200).min(1, 'Choose at least one photo') }).strict();
export const updateItemSchema = nonEmpty(
  z.object({ title: shortText(150).optional(), caption: shortText(500).optional(), order: order.optional() }).strict(),
);
export const reorderSchema = z
  .object({ ids: objectIdList(1000).min(1).refine((ids) => new Set(ids).size === ids.length, 'Each item can appear only once') })
  .strict();
export const itemParams = z.object({ id: objectId, itemId: objectId });

// ── Videos (YouTube) ──
/** Accepts a YouTube link (watch, youtu.be, shorts, embed) or the 11-character id. */
export const youtubeId = z
  .string()
  .trim()
  .max(300)
  .transform((value, ctx) => {
    const match =
      value.match(/^[\w-]{11}$/) ??
      value.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/);
    if (!match) {
      ctx.addIssue({ code: 'custom', message: 'Enter a YouTube link or video id' });
      return z.NEVER;
    }
    return match[1] ?? match[0];
  });

const videoFields = {
  youtube: youtubeId,
  title: shortText(150).optional(),
  caption: shortText(500).optional(),
  albumId: objectId.nullable().optional(),
  order: order.optional(),
};
export const createVideoSchema = z.object(videoFields).strict();
export const updateVideoSchema = nonEmpty(z.object(videoFields).partial().strict());
