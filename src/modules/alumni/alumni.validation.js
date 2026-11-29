import { z } from 'zod';
import { ALUMNI_STATUS, PUBLISH_STATUS, PLEDGE_TYPES, PLEDGE_STATUS } from '../../models/constants.js';
import { objectId, phone, personName, httpUrl, dateTime, slug, shortText, longText, nonEmpty, paginationQuery } from '../../core/validators.js';

const optionalText = (max) => shortText(max).optional();
const batchYear = z.number().int().min(1950).max(new Date().getFullYear() + 1);

// ── Admin ──
export const listAlumniQuery = paginationQuery
  .extend({ status: z.enum(ALUMNI_STATUS).optional(), batchYear: z.coerce.number().int().optional(), q: optionalText(100) })
  .strict();
export const exportAlumniQuery = z.object({ status: z.enum(ALUMNI_STATUS).optional(), batch: z.coerce.number().int().optional() }).strict();
export const adminUpdateAlumniSchema = nonEmpty(
  z
    .object({
      name: personName.optional(),
      phone: phone.nullable().optional(),
      batchYear: batchYear.optional(),
      lastClass: optionalText(40),
      city: optionalText(80),
      country: optionalText(80),
      profession: optionalText(100),
      organization: optionalText(150),
      studentId: objectId.nullable().optional(), // link to the old student record
      status: z.enum(['approved', 'blocked']).optional(),
    })
    .strict(),
);
export const rejectSchema = z.object({ reason: optionalText(500) }).strict();

const eventFields = {
  title: shortText(200).min(1, 'Title is required'),
  description: longText(10000).optional(),
  startAt: dateTime,
  endAt: dateTime.nullable().optional(),
  venue: optionalText(200),
  onlineLink: httpUrl.optional(),
  coverImage: objectId.nullable().optional(),
  capacity: z.number().int().min(1).max(100000).nullable().optional(),
  registrationOpen: z.boolean().optional(),
  batchYears: z.array(batchYear).max(80).optional(),
  status: z.enum(PUBLISH_STATUS).optional(),
};
export const createEventSchema = z.object(eventFields).strict();
export const updateEventSchema = nonEmpty(z.object(eventFields).partial().strict());

const storyFields = {
  title: shortText(200).min(1, 'Title is required'),
  slug: slug.optional(),
  alumniId: objectId.nullable().optional(),
  body: longText(100000).optional(),
  image: objectId.nullable().optional(),
  featured: z.boolean().optional(),
  showOnPublicSite: z.boolean().optional(),
  status: z.enum(PUBLISH_STATUS).optional(),
};
export const createStorySchema = z.object(storyFields).strict();
export const updateStorySchema = nonEmpty(z.object(storyFields).partial().strict());

export const listPledgesQuery = paginationQuery.extend({ type: z.enum(PLEDGE_TYPES).optional(), status: z.enum(PLEDGE_STATUS).optional() }).strict();
export const updatePledgeSchema = nonEmpty(z.object({ status: z.enum(PLEDGE_STATUS).optional(), staffNote: longText(2000).optional() }).strict());

// ── Alumni portal ──
export const updateProfileSchema = nonEmpty(
  z
    .object({
      phone: phone.nullable().optional(),
      city: optionalText(80),
      country: optionalText(80),
      profession: optionalText(100),
      organization: optionalText(150),
      linkedin: httpUrl.nullable().optional(),
      achievements: longText(3000).optional(),
      bio: longText(3000).optional(),
      privacy: z
        .object({ showEmail: z.boolean(), showPhone: z.boolean(), showCity: z.boolean(), inDirectory: z.boolean() })
        .partial()
        .strict()
        .optional(),
      interests: z.object({ mentorship: z.boolean(), donation: z.boolean(), volunteering: z.boolean() }).partial().strict().optional(),
      announcements: z.boolean().optional(),
    })
    .strict(),
);
export const directoryQuery = paginationQuery
  .extend({
    batch: z.coerce.number().int().optional(),
    city: optionalText(80),
    profession: optionalText(100),
    q: optionalText(100),
  })
  .strict();
export const registerEventSchema = z.object({ guests: z.number().int().min(0).max(10).default(0), note: optionalText(300) }).strict();
export const pledgeSchema = z
  .object({
    type: z.enum(PLEDGE_TYPES),
    message: longText(2000).optional(),
    amountRange: optionalText(60),
    areas: z.array(shortText(60).min(1)).max(10).optional(),
    availability: optionalText(200),
  })
  .strict();
