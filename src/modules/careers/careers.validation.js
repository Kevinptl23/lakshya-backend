import { z } from 'zod';
import { JOB_STATUS, APPLICATION_STATUS } from '../../models/constants.js';
import { objectId, email, phone, personName, isoDate, shortText, longText, nonEmpty, paginationQuery } from '../../core/validators.js';

const optionalText = (max) => shortText(max).optional();

const jobFields = {
  title: shortText(150).min(1, 'Title is required'),
  department: optionalText(100),
  employmentType: optionalText(50),
  description: longText(50000).optional(),
  qualifications: longText(10000).optional(),
  experience: optionalText(100),
  openings: z.number().int().min(1).max(500).optional(),
  lastDate: isoDate.nullable().optional(),
  status: z.enum(JOB_STATUS).optional(),
};
export const createJobSchema = z.object(jobFields).strict();
export const updateJobSchema = nonEmpty(z.object(jobFields).partial().strict());
export const listJobsQuery = paginationQuery.extend({ status: z.enum(JOB_STATUS).optional(), q: optionalText(100) }).strict();

export const listApplicationsQuery = paginationQuery
  .extend({ jobId: objectId.optional(), status: z.enum(APPLICATION_STATUS).optional(), q: optionalText(100) })
  .strict();
export const exportApplicationsQuery = z.object({ jobId: objectId.optional(), status: z.enum(APPLICATION_STATUS).optional() }).strict();
export const updateApplicationSchema = nonEmpty(
  z.object({ status: z.enum(APPLICATION_STATUS).optional(), notes: longText(5000).optional() }).strict(),
);

// Public form (multipart: all fields arrive as text)
export const applySchema = z
  .object({
    name: personName,
    email,
    phone,
    experience: optionalText(100),
    currentOrganization: optionalText(150),
    coverLetter: longText(5000).optional(),
  })
  .strict();
