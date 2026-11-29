import { z } from 'zod';

// Reusable zod pieces for request validation.

export const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

export const email = z.string().trim().toLowerCase().max(254).email('Enter a valid email');

export const password = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128, 'Password is too long')
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/\d/, 'Password must contain a number');

export const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9][0-9 -]{6,18}$/, 'Enter a valid phone number');

export const personName = z.string().trim().min(2, 'Name is too short').max(100, 'Name is too long');

export const idParams = z.object({ id: objectId });

export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/** Query-string boolean: "true" / "false" / "1" / "0". */
export const queryBoolean = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

/** At least one field must be sent (for PATCH bodies). */
export const nonEmpty = (schema) =>
  schema.refine((data) => Object.keys(data).length > 0, { message: 'Send at least one field to update' });

/** Escape user text before using it inside a MongoDB $regex. */
export const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ── Content ──
export const slug = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and dashes (e.g. annual-day-2026)');

/** "2026-04-01" → Date at UTC midnight */
export const isoDate = z.iso.date('Use the format YYYY-MM-DD').transform((s) => new Date(`${s}T00:00:00.000Z`));

/** ISO date-time with timezone, e.g. "2026-04-01T09:30:00+05:30" → Date */
export const dateTime = z.iso.datetime({ offset: true, message: 'Use an ISO date-time, e.g. 2026-04-01T09:30:00+05:30' }).transform((s) => new Date(s));

export const httpUrl = z.url({ protocol: /^https?$/, message: 'Enter a valid http(s) link' }).max(1000);

/** A website link: full http(s) URL or a path on this site ("/about"). */
export const link = z.union([httpUrl, z.string().trim().regex(/^\/[^\s]*$/, 'Use a full URL or a path starting with /').max(500)]);

export const shortText = (max = 200) => z.string().trim().max(max);
export const longText = (max = 20000) => z.string().max(max);
export const order = z.number().int().min(0).max(100000);
export const objectIdList = (max = 100) => z.array(objectId).max(max);

export const seo = z
  .object({
    metaTitle: shortText(70).optional(),
    metaDescription: shortText(170).optional(),
    ogImage: objectId.nullable().optional(),
    canonical: httpUrl.optional(),
    noIndex: z.boolean().optional(),
  })
  .strict();

/** Multipart forms send everything as text: "true"/"false" → boolean. */
export const formBoolean = z.union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')]);

export const sortQuery = (fields, fallback) => z.enum(fields.flatMap((f) => [f, `-${f}`])).default(fallback);

/** "-createdAt" → { createdAt: -1 } */
export const toSort = (sort) => ({ [sort.replace(/^-/, '')]: sort.startsWith('-') ? -1 : 1 });
