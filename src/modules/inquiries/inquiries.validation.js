import { z } from 'zod';
import { INQUIRY_TYPES, INQUIRY_STATUS, SUBSCRIBER_STATUS } from '../../models/constants.js';
import { objectId, email, phone, personName, dateTime, shortText, longText, nonEmpty, paginationQuery } from '../../core/validators.js';

const optionalText = (max) => shortText(max).optional();

const filters = {
  type: z.enum(INQUIRY_TYPES).optional(),
  status: z.enum(INQUIRY_STATUS).optional(),
  from: dateTime.optional(),
  to: dateTime.optional(),
  q: optionalText(100),
};
export const listInquiriesQuery = paginationQuery.extend(filters).strict();
export const exportInquiriesQuery = z.object(filters).strict();
export const updateInquirySchema = nonEmpty(
  z.object({ status: z.enum(INQUIRY_STATUS).optional(), assignedTo: objectId.nullable().optional() }).strict(),
);
export const addNoteSchema = z.object({ text: shortText(2000).min(1, 'Write a note') }).strict();

export const listSubscribersQuery = paginationQuery
  .extend({ status: z.enum(SUBSCRIBER_STATUS).optional(), q: optionalText(100) })
  .strict();

// ── Public forms ──
export const createInquirySchema = z
  .object({
    type: z.enum(INQUIRY_TYPES),
    name: personName,
    email: email.optional(),
    phone: phone.optional(),
    grade: optionalText(40),
    studentName: optionalText(100),
    subject: optionalText(200),
    message: longText(5000).optional(),
    source: optionalText(200),
  })
  .strict()
  .refine((i) => i.email || i.phone, { message: 'Enter an email or a phone number', path: ['email'] });

export const subscribeSchema = z.object({ email, name: personName.optional(), source: optionalText(100) }).strict();
export const unsubscribeParams = z.object({ token: z.string().min(10).max(2000) });
