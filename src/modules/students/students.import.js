import { Student, SchoolClass, AcademicYear } from '../../models/index.js';
import { EMAIL_REGEX } from '../../models/helpers.js';
import { buildWorkbook, normalizeHeader, parseExcelDate } from '../../lib/excel.js';

/**
 * Student Excel import. One row per student; the admission number decides
 * whether the student is new (added) or already exists (updated).
 * Column names are matched loosely ("Admission No", "admission no.", "ADMISSION NO" all work).
 */
export const STUDENT_COLUMNS = [
  { header: 'Admission No', field: 'admissionNo', required: true, example: 'A2026001' },
  { header: 'First Name', field: 'firstName', required: true, example: 'Riya' },
  { header: 'Middle Name', field: 'middleName', example: 'Mahesh' },
  { header: 'Last Name', field: 'lastName', example: 'Shah' },
  { header: 'Date of Birth', field: 'dob', required: true, example: '20-05-2014' },
  { header: 'Gender', field: 'gender', example: 'female' },
  { header: 'GR No', field: 'grNo', example: '1234' },
  { header: 'Admission Date', field: 'admissionDate', example: '01-06-2020' },
  { header: 'Class', field: 'className', required: true, example: 'Grade 6' },
  { header: 'Division', field: 'division', example: 'A' },
  { header: 'Roll No', field: 'rollNo', example: '12' },
  { header: 'Father Name', field: 'fatherName', example: 'Mahesh Shah' },
  { header: 'Father Email', field: 'fatherEmail', example: 'mahesh@example.com' },
  { header: 'Father Phone', field: 'fatherPhone', example: '9876543210' },
  { header: 'Mother Name', field: 'motherName', example: 'Meera Shah' },
  { header: 'Mother Email', field: 'motherEmail', example: 'meera@example.com' },
  { header: 'Mother Phone', field: 'motherPhone', example: '9876543211' },
  { header: 'Guardian Name', field: 'guardianName', example: '' },
  { header: 'Guardian Email', field: 'guardianEmail', example: '' },
  { header: 'Guardian Phone', field: 'guardianPhone', example: '' },
  { header: 'Address', field: 'address', example: '12 MG Road, Pune' },
];

const FIELD_BY_HEADER = new Map(STUDENT_COLUMNS.map((c) => [normalizeHeader(c.header), c.field]));
const BATCH = 500;

/** Empty Excel file with the right columns and one example row. */
export const studentTemplate = () =>
  buildWorkbook([
    {
      name: 'Students',
      columns: STUDENT_COLUMNS.map((c) => ({ header: c.required ? `${c.header} *` : c.header, key: c.field, width: 18 })),
      rows: [Object.fromEntries(STUDENT_COLUMNS.map((c) => [c.field, c.example]))],
    },
  ]);

const text = (v, max = 200) => (v === '' || v === undefined || v === null ? undefined : String(v).trim().slice(0, max));

function toFields(values) {
  const out = {};
  for (const [header, value] of Object.entries(values)) {
    const field = FIELD_BY_HEADER.get(normalizeHeader(header).replace(/\s*\*$/, ''));
    if (field) out[field] = value;
  }
  return out;
}

/** Validate one row → { data } or { error }. */
function parseRow(raw, classesByName) {
  const f = toFields(raw);
  const problems = [];

  const admissionNo = text(f.admissionNo, 30)?.toUpperCase();
  if (!admissionNo || !/^[A-Z0-9/-]{1,30}$/.test(admissionNo)) problems.push('Admission No is missing or invalid');
  const firstName = text(f.firstName, 60);
  if (!firstName) problems.push('First Name is required');
  const dob = parseExcelDate(f.dob);
  if (!dob) problems.push('Date of Birth is missing or not a valid date (use DD-MM-YYYY)');
  const admissionDate = f.admissionDate ? parseExcelDate(f.admissionDate) : undefined;
  if (f.admissionDate && !admissionDate) problems.push('Admission Date is not a valid date');

  const cls = classesByName.get(String(f.className ?? '').trim().toLowerCase());
  if (!cls) problems.push(`Class "${f.className ?? ''}" does not exist`);
  const division = text(f.division, 5)?.toUpperCase() ?? cls?.divisions[0];
  if (cls && division && !cls.divisions.includes(division)) problems.push(`Division ${division} does not exist in ${cls.name}`);

  const gender = text(f.gender, 10)?.toLowerCase();
  if (gender && !['male', 'female', 'other'].includes(gender)) problems.push('Gender must be male, female or other');

  const guardians = [];
  for (const relation of ['father', 'mother', 'guardian']) {
    const name = text(f[`${relation}Name`], 100);
    const email = text(f[`${relation}Email`], 254)?.toLowerCase();
    const phone = text(f[`${relation}Phone`], 20);
    if (!name && !email && !phone) continue;
    if (!name) problems.push(`${relation} name is required when email or phone is given`);
    if (email && !EMAIL_REGEX.test(email)) problems.push(`${relation} email is not valid`);
    if (phone && !/^\+?[0-9][0-9 -]{6,18}$/.test(phone)) problems.push(`${relation} phone is not valid`);
    guardians.push({ relation, name, email, phone, isPrimary: guardians.length === 0 });
  }

  if (problems.length) return { error: problems.join('; ') };
  return {
    data: {
      admissionNo,
      firstName,
      middleName: text(f.middleName, 60),
      lastName: text(f.lastName, 60),
      dob,
      gender,
      grNo: text(f.grNo, 30),
      admissionDate,
      address: text(f.address, 500),
      classId: cls._id,
      division,
      rollNo: text(f.rollNo, 10),
      guardians,
    },
  };
}

export async function importStudentRows({ rows, context, actorId }) {
  const year = context.academicYearId
    ? await AcademicYear.findById(context.academicYearId).lean()
    : await AcademicYear.findOne({ isCurrent: true }).lean();
  if (!year) throw Object.assign(new Error('No academic year chosen and no current year is set'), { status: 400 });

  const classes = await SchoolClass.find().lean();
  const classesByName = new Map(classes.map((c) => [c.name.trim().toLowerCase(), c]));

  const failed = [];
  const valid = [];
  const seen = new Set();
  for (const row of rows) {
    const { data, error } = parseRow(row.values, classesByName);
    if (error) failed.push({ rowNumber: row.rowNumber, values: row.values, error });
    else if (seen.has(data.admissionNo)) failed.push({ rowNumber: row.rowNumber, values: row.values, error: 'Admission No appears twice in this file' });
    else {
      seen.add(data.admissionNo);
      valid.push({ ...row, data });
    }
  }

  let inserted = 0;
  let updated = 0;
  for (let i = 0; i < valid.length; i += BATCH) {
    const batch = valid.slice(i, i + BATCH);
    const existing = await Student.find({ admissionNo: { $in: batch.map((r) => r.data.admissionNo) } })
      .setOptions({ withDeleted: true })
      .select('admissionNo deletedAt')
      .lean();
    const existingByNo = new Map(existing.map((s) => [s.admissionNo, s]));

    const ops = [];
    for (const { data, rowNumber, values } of batch) {
      const { classId, division, rollNo, guardians, ...fields } = data;
      const current = { academicYearId: year._id, classId, division, rollNo };
      const clean = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
      const found = existingByNo.get(data.admissionNo);
      if (found?.deletedAt) {
        failed.push({ rowNumber, values, error: 'This admission number belongs to a deleted student (restore it first)' });
      } else if (found) {
        ops.push({
          updateOne: {
            filter: { _id: found._id },
            update: { $set: { ...clean, current, ...(guardians.length ? { guardians } : {}), updatedBy: actorId } },
          },
        });
        updated += 1;
      } else {
        ops.push({ insertOne: { document: { ...clean, current, guardians, createdBy: actorId, updatedBy: actorId } } });
        inserted += 1;
      }
    }
    if (ops.length) await Student.bulkWrite(ops, { ordered: false });
  }
  return { inserted, updated, failed };
}
