import { z } from 'zod';
import { RESULT_STATUS } from '../../models/constants.js';
import { objectId, objectIdList, isoDate, shortText, nonEmpty, paginationQuery } from '../../core/validators.js';

const optionalText = (max) => shortText(max).optional();

// ── Exams ──
const examFields = {
  academicYearId: objectId,
  name: shortText(80).min(1, 'Exam name is required'),
  classIds: objectIdList(100).min(1, 'Choose at least one class'),
  resultDate: isoDate.nullable().optional(),
};
export const createExamSchema = z.object(examFields).strict();
export const updateExamSchema = nonEmpty(z.object(examFields).partial().strict());
export const listExamsQuery = paginationQuery
  .extend({ academicYearId: objectId.optional(), status: z.enum(['draft', 'published']).optional() })
  .strict();
export const publishSchema = z.object({ notify: z.boolean().default(true) }).strict();
export const templateQuery = z.object({ classId: objectId.optional() }).strict();

// ── Results ──
export const listResultsQuery = paginationQuery
  .extend({
    examId: objectId.optional(),
    classId: objectId.optional(),
    division: z.string().trim().toUpperCase().max(5).optional(),
    status: z.enum(RESULT_STATUS).optional(),
    q: optionalText(100),
  })
  .strict();

const subject = z
  .object({
    name: shortText(80).min(1),
    code: optionalText(20),
    maxMarks: z.number().min(0).max(1000).optional(),
    marks: z.number().min(0).max(1000).nullable().optional(), // null = absent / grade only
    grade: optionalText(10),
    remark: optionalText(200),
  })
  .strict()
  .refine((s) => s.marks === undefined || s.marks === null || s.maxMarks === undefined || s.marks <= s.maxMarks, {
    message: 'Marks cannot be more than the maximum',
    path: ['marks'],
  });

export const updateResultSchema = nonEmpty(
  z
    .object({
      subjects: z.array(subject).min(1).max(40),
      totals: z
        .object({ grade: optionalText(10), rank: z.number().int().min(1).optional(), result: optionalText(30) })
        .strict(),
      attendance: z
        .object({ present: z.number().int().min(0), total: z.number().int().min(0) })
        .strict()
        .refine((a) => a.present <= a.total, 'Present days cannot be more than the total'),
      teacherRemark: optionalText(1000),
      status: z.enum(RESULT_STATUS), // withhold one student's result, or release it again
    })
    .partial()
    .strict(),
);
