import { z } from 'zod';
import { LC_STATUS } from '../../models/constants.js';
import { objectId, isoDate, shortText, nonEmpty, paginationQuery } from '../../core/validators.js';

const optionalText = (max) => shortText(max).optional();

/** The fields printed on the certificate. */
const lcData = z
  .object({
    dateOfLeaving: isoDate.optional(),
    reason: optionalText(300),
    conduct: optionalText(100),
    lastClass: optionalText(60),
    lastExam: optionalText(100),
    progress: optionalText(100),
    remarks: optionalText(500),
    extra: z.record(z.string().trim().max(60), z.string().trim().max(300)).optional(), // board-specific rows
  })
  .strict()
  .refine((d) => !d.extra || Object.keys(d.extra).length <= 15, 'At most 15 extra rows');

export const listCertificatesQuery = paginationQuery
  .extend({ status: z.enum(LC_STATUS).optional(), studentId: objectId.optional(), q: optionalText(100) })
  .strict();

export const createCertificateSchema = z.object({ studentId: objectId, data: lcData.optional() }).strict();
export const updateCertificateSchema = nonEmpty(z.object({ data: lcData }).strict());
export const reasonSchema = z.object({ reason: shortText(500).min(3, 'Give a reason') }).strict();
export const optionalReasonSchema = z.object({ reason: optionalText(500) }).strict();

// Upload a scanned, already signed certificate (multipart: "data" may be sent as JSON text)
export const uploadCertificateSchema = z.object({ studentId: objectId, serialNo: optionalText(40), data: lcData.optional() }).strict();

// Student portal
export const studentRequestSchema = z.object({ reason: shortText(500).min(3, 'Tell us why the certificate is needed') }).strict();
