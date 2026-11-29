import { z } from 'zod';
import { PAGE_SECTIONS, PUBLISH_STATUS, MENU_LOCATIONS } from '../../models/constants.js';
import {
  objectId,
  objectIdList,
  email,
  phone,
  slug,
  seo,
  link,
  httpUrl,
  dateTime,
  shortText,
  longText,
  order,
  nonEmpty,
  paginationQuery,
} from '../../core/validators.js';
import { youtubeId } from '../media/media.validation.js';

// ── Site settings (each group is optional; groups sent replace those fields) ──
const optionalText = (max) => shortText(max).optional();
export const updateSettingsSchema = nonEmpty(
  z
    .object({
      school: z
        .object({
          name: optionalText(150),
          shortName: optionalText(50),
          logo: objectId.nullable().optional(),
          favicon: objectId.nullable().optional(),
          affiliation: optionalText(200),
          vision: longText(3000).optional(),
          mission: longText(3000).optional(),
          motto: optionalText(300),
        })
        .strict(),
      contact: z
        .object({
          email: email.optional(),
          phones: z.array(phone).max(5).optional(),
          address: optionalText(500),
          mapEmbedUrl: httpUrl.optional(),
          officeHours: optionalText(200),
        })
        .strict(),
      social: z
        .object({
          facebook: httpUrl.optional(),
          instagram: httpUrl.optional(),
          youtube: httpUrl.optional(),
          linkedin: httpUrl.optional(),
          x: httpUrl.optional(),
          whatsappNumber: phone.optional(),
        })
        .strict(),
      analytics: z
        .object({
          googleAnalyticsId: z.string().regex(/^G-[A-Z0-9]{4,12}$/, 'Looks like G-XXXXXXX').optional(),
          googleTagManagerId: z.string().regex(/^GTM-[A-Z0-9]{4,10}$/, 'Looks like GTM-XXXXXX').optional(),
        })
        .strict(),
      fastFacts: z
        .array(z.object({ label: shortText(60).min(1), value: shortText(40).min(1), icon: optionalText(40) }).strict())
        .max(12),
      brochureFile: objectId.nullable(),
      email: z
        .object({
          fromName: optionalText(100),
          fromEmail: email.optional(),
          replyTo: email.optional(),
          inquiryAlertTo: z.array(email).max(10).optional(),
        })
        .strict(),
      appointments: z
        .object({
          timezone: z.string().refine((tz) => Intl.supportedValuesOf('timeZone').includes(tz), 'Unknown timezone').optional(),
          defaultSlotMinutes: z.number().int().min(5).max(240).optional(),
          reminderOffsetsMinutes: z.array(z.number().int().min(5).max(7 * 1440)).max(3).optional(),
        })
        .strict(),
    })
    .partial()
    .strict(),
);

// ── Pages: a list of typed content blocks ──
const fileRef = objectId;
const blockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('richText'), data: z.object({ html: longText(100000) }).strict() }),
  z.object({ type: z.literal('image'), data: z.object({ fileId: fileRef, alt: optionalText(200), caption: optionalText(300) }).strict() }),
  z.object({
    type: z.literal('gallery'),
    data: z.object({ fileIds: objectIdList(60).optional(), albumId: objectId.optional() }).strict(),
  }),
  z.object({
    type: z.literal('cards'),
    data: z
      .object({
        title: optionalText(150),
        items: z
          .array(z.object({ title: shortText(150), text: optionalText(1000), fileId: fileRef.optional(), link: link.optional() }).strict())
          .max(30),
      })
      .strict(),
  }),
  z.object({
    type: z.literal('faq'),
    data: z.object({ items: z.array(z.object({ question: shortText(300), answer: longText(5000) }).strict()).max(50) }).strict(),
  }),
  z.object({
    type: z.literal('download'),
    data: z.object({ items: z.array(z.object({ title: shortText(150), fileId: fileRef }).strict()).max(50) }).strict(),
  }),
  z.object({ type: z.literal('video'), data: z.object({ youtube: youtubeId, title: optionalText(150) }).strict() }),
  z.object({
    type: z.literal('cta'),
    data: z.object({ title: shortText(150), text: optionalText(500), buttonLabel: shortText(40), link }).strict(),
  }),
]);

const pageFields = {
  slug,
  title: shortText(150).min(1, 'Title is required'),
  section: z.enum(PAGE_SECTIONS).optional(),
  blocks: z.array(blockSchema).max(100).optional(),
  seo: seo.optional(),
  status: z.enum(PUBLISH_STATUS).optional(),
  order: order.optional(),
};
export const createPageSchema = z.object(pageFields).strict();
export const updatePageSchema = nonEmpty(z.object(pageFields).partial().strict());
export const listPagesQuery = paginationQuery
  .extend({ section: z.enum(PAGE_SECTIONS).optional(), status: z.enum(PUBLISH_STATUS).optional(), q: optionalText(100) })
  .strict();

// ── Menus (up to 3 levels deep) ──
const menuItem = (depth) =>
  z
    .object({
      label: shortText(60).min(1),
      url: link.optional(),
      pageId: objectId.optional(),
      openInNewTab: z.boolean().optional(),
      order: order.optional(),
      ...(depth > 1 ? { children: z.array(menuItem(depth - 1)).max(30).optional() } : {}),
    })
    .strict()
    .refine((i) => i.url || i.pageId || i.children?.length, 'Each menu item needs a link, a page or sub-items');

export const menuParams = z.object({ location: z.enum(MENU_LOCATIONS) });
export const updateMenuSchema = z.object({ items: z.array(menuItem(3)).max(30) }).strict();

// ── Banners ──
const bannerFields = {
  title: optionalText(150),
  subtitle: optionalText(300),
  image: objectId,
  mobileImage: objectId.nullable().optional(),
  link: link.optional(),
  order: order.optional(),
  active: z.boolean().optional(),
  startAt: dateTime.nullable().optional(),
  endAt: dateTime.nullable().optional(),
};
const datesInOrder = (b) => !b.startAt || !b.endAt || b.endAt > b.startAt;
export const createBannerSchema = z.object(bannerFields).strict().refine(datesInOrder, { message: 'End must be after start', path: ['endAt'] });
export const updateBannerSchema = nonEmpty(z.object(bannerFields).partial().strict()).refine(datesInOrder, {
  message: 'End must be after start',
  path: ['endAt'],
});

// ── URL redirects (old website addresses) ──
const path = z
  .string()
  .trim()
  .regex(/^\/[^\s?#]*$/, 'Use a path starting with / (no domain, no ?query)')
  .max(500)
  .transform((p) => (p.length > 1 ? p.replace(/\/+$/, '') : p));
const redirectFields = { from: path, to: link, code: z.union([z.literal(301), z.literal(302)]).optional(), active: z.boolean().optional() };
export const createRedirectSchema = z.object(redirectFields).strict().refine((r) => r.from !== r.to, { message: 'From and to are the same', path: ['to'] });
export const updateRedirectSchema = nonEmpty(z.object(redirectFields).partial().strict());
export const listRedirectsQuery = paginationQuery.extend({ q: optionalText(200) }).strict();
