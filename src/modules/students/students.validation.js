import { z } from 'zod';
import { GENDERS, STUDENT_STATUS, GUARDIAN_RELATIONS } from '../../models/constants.js';
import { objectId, email, phone, personName, isoDate, shortText, nonEmpty, paginationQuery, sortQuery } from '../../core/validators.js';

const optionalText = (max) => shortText(max).optional();
export const admissionNo = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9/-]{1,30}$/, 'Admission number may contain letters, numbers, / and -');
export const division = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,5}$/, 'Invalid division');

const guardian = z
  .object({
    relation: z.enum(GUARDIAN_RELATIONS),
    name: personName,
    email: email.optional(),
    phone: phone.optional(),
    isPrimary: z.boolean().optional(),
  })
  .strict();

const enrollment = z
  .object({ academicYearId: objectId, classId: objectId, division: division.optional(), rollNo: optionalText(10) })
  .strict();

const extra = z
  .object({
    nationality: optionalText(50),
    religion: optionalText(50),
    caste: optionalText(50),
    motherTongue: optionalText(50),
    placeOfBirth: optionalText(100),
    aadhaarLast4: z.string().regex(/^\d{4}$/, 'Only the last 4 digits').optional(), // never the full number
  })
  .strict();

const studentFields = {
  admissionNo,
  grNo: optionalText(30),
  firstName: shortText(60).min(1, 'First name is required'),
  middleName: optionalText(60),
  lastName: optionalText(60),
  dob: isoDate,
  gender: z.enum(GENDERS).optional(),
  admissionDate: isoDate.optional(),
  current: enrollment.optional(),
  guardians: z.array(guardian).max(4).optional(),
  address: optionalText(500),
  extra: extra.optional(),
};
export const createStudentSchema = z.object(studentFields).strict();
export const updateStudentSchema = nonEmpty(
  z
    .object({ ...studentFields, status: z.enum(STUDENT_STATUS), current: enrollment.nullable() })
    .partial()
    .strict(),
);

const listFilters = {
  q: optionalText(100), // name or admission no.
  academicYearId: objectId.optional(),
  classId: objectId.optional(),
  division: division.optional(),
  status: z.enum(STUDENT_STATUS).optional(),
};
export const listStudentsQuery = paginationQuery
  .extend({ ...listFilters, sort: sortQuery(['admissionNo', 'firstName', 'createdAt'], 'admissionNo') })
  .strict();
export const exportStudentsQuery = z.object(listFilters).strict();

export const importBody = z.object({ academicYearId: objectId.optional() }).strict();

export const promoteSchema = z
  .object({
    fromAcademicYearId: objectId,
    toAcademicYearId: objectId,
    classId: objectId,
    divisions: z.array(division).max(26).optional(), // empty = all divisions
    exceptions: z
      .array(z.object({ studentId: objectId, result: z.enum(['detained', 'left']) }).strict())
      .max(500)
      .optional(),
    dryRun: z.boolean().optional(), // true = only count, change nothing
  })
  .strict()
  .refine((p) => p.fromAcademicYearId !== p.toAcademicYearId, { message: 'Choose a different academic year', path: ['toAcademicYearId'] });
