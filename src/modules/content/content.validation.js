import { z } from 'zod';
import { POST_TYPES, PUBLISH_STATUS, EVENT_CATEGORIES, EVENT_AUDIENCE, PEOPLE_TYPES } from '../../models/constants.js';
import {
  objectId,
  objectIdList,
  slug,
  seo,
  link,
  dateTime,
  shortText,
  longText,
  order,
  nonEmpty,
  paginationQuery,
  queryBoolean,
} from '../../core/validators.js';

const optionalText = (max) => shortText(max).optional();

// ── Posts: news, achievements, circulars, highlights, focus-on, activity schedules, food menus ──
const postFields = {
  type: z.enum(POST_TYPES),
  title: shortText(200).min(1, 'Title is required'),
  slug: slug.optional(), // made from the title when empty
  excerpt: optionalText(500),
  body: longText(200000).optional(),
  coverImage: objectId.nullable().optional(),
  category: optionalText(60),
  year: z.number().int().min(1950).max(2100).optional(),
  tags: z.array(shortText(40).min(1)).max(20).optional(),
  attachments: objectIdList(20).optional(),
  link: link.optional(),
  seo: seo.optional(),
  status: z.enum(PUBLISH_STATUS).optional(),
  publishedAt: dateTime.optional(), // back-date old news during migration
  pinned: z.boolean().optional(),
};
export const createPostSchema = z.object(postFields).strict();
const { type: _type, ...editable } = postFields; // the type of a post cannot change
export const updatePostSchema = nonEmpty(z.object(editable).partial().strict());
export const listPostsQuery = paginationQuery
  .extend({
    type: z.enum(POST_TYPES).optional(),
    status: z.enum(PUBLISH_STATUS).optional(),
    year: z.coerce.number().int().optional(),
    category: optionalText(60),
    q: optionalText(100),
  })
  .strict();

// ── Calendar events ──
const eventFields = {
  title: shortText(200).min(1, 'Title is required'),
  description: longText(5000).optional(),
  startAt: dateTime,
  endAt: dateTime,
  allDay: z.boolean().optional(),
  category: z.enum(EVENT_CATEGORIES).optional(),
  location: optionalText(200),
  coverImage: objectId.nullable().optional(),
  isHighlight: z.boolean().optional(),
  audience: z.enum(EVENT_AUDIENCE).optional(),
  status: z.enum(PUBLISH_STATUS).optional(),
};
const endAfterStart = (e) => !e.startAt || !e.endAt || e.endAt >= e.startAt;
const endMessage = { message: 'End must be on or after the start', path: ['endAt'] };
export const createEventSchema = z.object(eventFields).strict().refine(endAfterStart, endMessage);
export const updateEventSchema = nonEmpty(z.object(eventFields).partial().strict()).refine(endAfterStart, endMessage);
export const listEventsQuery = paginationQuery
  .extend({
    from: dateTime.optional(),
    to: dateTime.optional(),
    category: z.enum(EVENT_CATEGORIES).optional(),
    audience: z.enum(EVENT_AUDIENCE).optional(),
  })
  .strict();

// ── People (faculty, advisory board, management, founder) ──
const personFields = {
  type: z.enum(PEOPLE_TYPES),
  name: shortText(120).min(2, 'Name is required'),
  designation: optionalText(120),
  department: optionalText(120),
  qualification: optionalText(200),
  experience: optionalText(100),
  photoFileId: objectId.nullable().optional(),
  bio: longText(5000).optional(),
  message: longText(20000).optional(),
  order: order.optional(),
  active: z.boolean().optional(),
};
export const createPersonSchema = z.object(personFields).strict();
export const updatePersonSchema = nonEmpty(z.object(personFields).partial().strict());
export const listPeopleQuery = z
  .object({ type: z.enum(PEOPLE_TYPES).optional(), active: queryBoolean.optional() })
  .strict();

// ── Mandatory public disclosure ──
const disclosureFields = {
  section: shortText(120).min(1, 'Section is required'),
  title: shortText(200).min(1, 'Title is required'),
  value: optionalText(1000),
  fileId: objectId.nullable().optional(),
  order: order.optional(),
  active: z.boolean().optional(),
};
export const createDisclosureSchema = z
  .object(disclosureFields)
  .strict()
  .refine((d) => d.value || d.fileId, { message: 'Enter a value or attach a document', path: ['value'] });
export const updateDisclosureSchema = nonEmpty(z.object(disclosureFields).partial().strict());
