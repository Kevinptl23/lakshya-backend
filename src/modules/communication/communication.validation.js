import { z } from 'zod';
import { EMAIL_CATEGORIES, EMAIL_STATUS, CAMPAIGN_STATUS, CAMPAIGN_AUDIENCE, SUPPRESSION_SCOPE, SUPPRESSION_REASONS } from '../../models/constants.js';
import { objectId, objectIdList, email, dateTime, shortText, longText, nonEmpty, paginationQuery } from '../../core/validators.js';

const optionalText = (max) => shortText(max).optional();
export const templateKey = z.string().trim().toLowerCase().regex(/^[a-z0-9_]{2,60}$/, 'Use lowercase letters, numbers and _');

// ── Templates ──
export const templateParams = z.object({ key: templateKey });
export const saveTemplateSchema = z
  .object({
    name: shortText(100).min(1, 'Name is required'),
    description: optionalText(500),
    subject: shortText(250).min(1, 'Subject is required'),
    html: longText(200000).min(1, 'Content is required'),
    variables: z.array(z.string().trim().regex(/^[\w.]{1,60}$/)).max(50).optional(),
    category: z.enum(EMAIL_CATEGORIES).optional(),
    active: z.boolean().optional(),
  })
  .strict();
export const previewSchema = z.object({ data: z.record(z.string(), z.unknown()).optional() }).strict();

// ── Campaigns ──
const audience = z
  .object({
    type: z.enum(CAMPAIGN_AUDIENCE),
    academicYearId: objectId.optional(), // default: the current year
    classIds: objectIdList(100).optional(),
    divisions: z.array(z.string().trim().toUpperCase().max(5)).max(26).optional(),
    studentIds: objectIdList(5000).optional(),
    batchYears: z.array(z.number().int().min(1950).max(2100)).max(100).optional(),
  })
  .strict()
  .superRefine((a, ctx) => {
    const need = (field, message) => {
      if (!a[field]?.length) ctx.addIssue({ code: 'custom', path: [field], message });
    };
    if (a.type === 'class' || a.type === 'division') need('classIds', 'Choose at least one class');
    if (a.type === 'division') need('divisions', 'Choose at least one division');
    if (a.type === 'students') need('studentIds', 'Choose at least one student');
    if (a.type === 'batch') need('batchYears', 'Choose at least one batch year');
  });

const campaignFields = {
  title: shortText(150).min(1, 'Title is required'),
  templateKey: templateKey.optional(),
  subject: optionalText(250),
  html: longText(200000).optional(),
  category: z.enum(EMAIL_CATEGORIES).optional(),
  audience,
  attachments: objectIdList(5).optional(),
};
const hasContent = (c) => c.templateKey || (c.subject && c.html);
export const createCampaignSchema = z
  .object(campaignFields)
  .strict()
  .refine(hasContent, { message: 'Choose a template, or write a subject and a message', path: ['subject'] });
export const updateCampaignSchema = nonEmpty(z.object(campaignFields).partial().strict());
export const listCampaignsQuery = paginationQuery.extend({ status: z.enum(CAMPAIGN_STATUS).optional() }).strict();
export const scheduleSchema = z
  .object({ scheduledAt: dateTime })
  .strict()
  .refine((s) => s.scheduledAt > new Date(Date.now() + 60_000), { message: 'Choose a time at least a minute from now', path: ['scheduledAt'] });

// ── Delivery log ──
export const listLogsQuery = paginationQuery
  .extend({
    status: z.enum(EMAIL_STATUS).optional(),
    to: optionalText(254),
    campaignId: objectId.optional(),
    templateKey: templateKey.optional(),
    from: dateTime.optional(),
    until: dateTime.optional(),
  })
  .strict();

// ── Suppression list ──
export const listSuppressionsQuery = paginationQuery
  .extend({ q: optionalText(254), reason: z.enum(SUPPRESSION_REASONS).optional() })
  .strict();
export const addSuppressionSchema = z
  .object({ email, scope: z.enum(SUPPRESSION_SCOPE).default('all'), detail: optionalText(300) })
  .strict();

// ── Provider webhook (normalised format: map your provider's payload to this) ──
export const webhookEventsSchema = z
  .object({
    events: z
      .array(
        z.object({
          type: z.enum(['delivered', 'bounced', 'complained', 'failed']),
          messageId: z.string().trim().max(300).optional(),
          email: z.string().trim().toLowerCase().max(254).optional(),
          reason: optionalText(500),
        }),
      )
      .min(1)
      .max(1000),
  })
  .strict();
