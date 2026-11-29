import { Exam, Result, Student, SchoolClass, AcademicYear } from '../../models/index.js';
import { buildWorkbook, normalizeHeader } from '../../lib/excel.js';
import { computeTotals } from './results.totals.js';

/**
 * Result Excel import: one row per student, one column per subject.
 *
 *   Admission No | Student Name | English (100) | Maths (100) | Drawing (Grade) | Grade | Result | Rank | Remark | Attendance Present | Attendance Total
 *
 * - "Subject (100)"   → marks out of 100. "AB" = absent.
 * - "Subject (Grade)" → a grade such as A1.
 * - Student Name / Roll No / Class / Division columns are only for reading; they are ignored.
 * Results of a published exam cannot be changed by import (unpublish first).
 */
const INFO_COLUMNS = new Set(['student name', 'name', 'roll no', 'class', 'division']);
const SPECIAL = {
  grade: 'grade',
  result: 'result',
  rank: 'rank',
  remark: 'teacherRemark',
  'teacher remark': 'teacherRemark',
  'attendance present': 'present',
  'attendance total': 'total',
};

/** "Maths (100)" → { name: 'Maths', maxMarks: 100 }, "Drawing (Grade)" → { name: 'Drawing', gradeOnly: true } */
export function parseSubjectHeader(header) {
  const m = String(header).trim().match(/^(.+?)\s*\(\s*(\d{1,4}|grade)\s*\)\s*\*?$/i);
  if (!m) return null;
  return /grade/i.test(m[2]) ? { name: m[1].trim(), gradeOnly: true } : { name: m[1].trim(), maxMarks: Number(m[2]) };
}

/** Pre-filled Excel: students of the exam's classes, with example subject columns. */
export async function resultTemplate(examId, classId) {
  const exam = await Exam.findById(examId).lean();
  const classIds = classId ? [classId] : exam.classIds;
  const students = await Student.find({ status: 'active', 'current.academicYearId': exam.academicYearId, 'current.classId': { $in: classIds } })
    .sort({ 'current.classId': 1, 'current.division': 1, 'current.rollNo': 1, firstName: 1 })
    .select('admissionNo firstName lastName current')
    .lean();
  const classes = new Map((await SchoolClass.find({ _id: { $in: classIds } }).lean()).map((c) => [String(c._id), c.name]));
  const subjects = ['English (100)', 'Mathematics (100)', 'Science (100)', 'Drawing (Grade)'];
  return buildWorkbook([
    {
      name: 'Results',
      columns: [
        { header: 'Admission No', key: 'admissionNo' },
        { header: 'Student Name', key: 'name', width: 28 },
        { header: 'Class', key: 'class' },
        { header: 'Division', key: 'division', width: 10 },
        ...subjects.map((s) => ({ header: s, key: s, width: 16 })),
        { header: 'Grade', key: 'grade', width: 10 },
        { header: 'Result', key: 'result' },
        { header: 'Rank', key: 'rank', width: 8 },
        { header: 'Remark', key: 'remark', width: 30 },
        { header: 'Attendance Present', key: 'present' },
        { header: 'Attendance Total', key: 'total' },
      ],
      rows: students.map((s) => ({
        admissionNo: s.admissionNo,
        name: [s.firstName, s.lastName].filter(Boolean).join(' '),
        class: classes.get(String(s.current.classId)) ?? '',
        division: s.current.division ?? '',
      })),
    },
  ]);
}

/** The class a student was in during the exam's academic year (current or from history). */
function enrollmentFor(student, yearId) {
  if (String(student.current?.academicYearId) === String(yearId)) return student.current;
  return student.history?.find((h) => String(h.academicYearId) === String(yearId)) ?? null;
}

function parseRow(values) {
  const subjects = [];
  const extra = {};
  const problems = [];
  let admissionNo;

  for (const [header, raw] of Object.entries(values)) {
    const key = normalizeHeader(header).replace(/\s*\*$/, '');
    const value = typeof raw === 'string' ? raw.trim() : raw;
    if (key === 'admission no') {
      admissionNo = String(value ?? '').trim().toUpperCase();
      continue;
    }
    if (INFO_COLUMNS.has(key)) continue;
    if (SPECIAL[key]) {
      if (value !== '' && value !== undefined) extra[SPECIAL[key]] = value;
      continue;
    }
    const subject = parseSubjectHeader(header);
    if (!subject) continue; // unknown column: ignored
    if (value === '' || value === undefined || value === null) continue; // subject not taken

    if (subject.gradeOnly) {
      subjects.push({ name: subject.name, grade: String(value).slice(0, 10) });
    } else if (/^(ab|absent)$/i.test(String(value))) {
      subjects.push({ name: subject.name, maxMarks: subject.maxMarks, marks: null, remark: 'Absent' });
    } else {
      const marks = Number(value);
      if (!Number.isFinite(marks) || marks < 0 || marks > subject.maxMarks) {
        problems.push(`${subject.name}: "${value}" is not a mark between 0 and ${subject.maxMarks}`);
      } else {
        subjects.push({ name: subject.name, maxMarks: subject.maxMarks, marks });
      }
    }
  }

  if (!admissionNo) problems.push('Admission No is missing');
  if (!subjects.length) problems.push('No subject marks found (columns must look like "Maths (100)")');
  const numberOrNull = (v) => (v === undefined ? undefined : Number(v));
  const present = numberOrNull(extra.present);
  const total = numberOrNull(extra.total);
  if (present !== undefined && (!Number.isInteger(present) || present < 0)) problems.push('Attendance Present must be a whole number');
  if (total !== undefined && (!Number.isInteger(total) || total < (present ?? 0))) problems.push('Attendance Total must be a whole number, at least the days present');
  if (extra.rank !== undefined && !Number.isInteger(Number(extra.rank))) problems.push('Rank must be a whole number');

  if (problems.length) return { error: problems.join('; ') };
  return {
    admissionNo,
    subjects,
    grade: extra.grade ? String(extra.grade).slice(0, 10) : undefined,
    result: extra.result ? String(extra.result).slice(0, 30) : undefined,
    rank: extra.rank !== undefined ? Number(extra.rank) : undefined,
    teacherRemark: extra.teacherRemark ? String(extra.teacherRemark).slice(0, 1000) : undefined,
    attendance: present !== undefined && total !== undefined ? { present, total } : undefined,
  };
}

export async function importResultRows({ rows, context, actorId }) {
  const exam = await Exam.findById(context.examId).lean();
  if (!exam) throw Object.assign(new Error('Exam not found'), { status: 404 });
  if (!(await AcademicYear.exists({ _id: exam.academicYearId }))) throw Object.assign(new Error('Academic year of the exam not found'), { status: 400 });

  const parsed = rows.map((r) => ({ ...r, parsed: parseRow(r.values) }));
  const admissionNos = parsed.filter((r) => !r.parsed.error).map((r) => r.parsed.admissionNo);
  const students = await Student.find({ admissionNo: { $in: admissionNos } }).select('admissionNo current history').lean();
  const byNo = new Map(students.map((s) => [s.admissionNo, s]));
  const existing = await Result.find({ examId: exam._id, studentId: { $in: students.map((s) => s._id) } }).select('studentId status').lean();
  const resultByStudent = new Map(existing.map((r) => [String(r.studentId), r]));
  const examClasses = new Set(exam.classIds.map(String));

  const failed = [];
  const seen = new Set();
  const ops = [];
  let inserted = 0;
  let updated = 0;

  for (const { rowNumber, values, parsed: p } of parsed) {
    const fail = (error) => failed.push({ rowNumber, values, error });
    if (p.error) {
      fail(p.error);
      continue;
    }
    const student = byNo.get(p.admissionNo);
    if (!student) {
      fail(`No student with admission no. ${p.admissionNo}`);
      continue;
    }
    if (seen.has(p.admissionNo)) {
      fail('Admission No appears twice in this file');
      continue;
    }
    seen.add(p.admissionNo);
    const enrollment = enrollmentFor(student, exam.academicYearId);
    if (!enrollment || !examClasses.has(String(enrollment.classId))) {
      fail('This student is not in a class of this exam');
      continue;
    }
    const current = resultByStudent.get(String(student._id));
    if (current && current.status !== 'draft') {
      fail(`This result is ${current.status}. Unpublish the exam to change it.`);
      continue;
    }

    const totals = { ...computeTotals(p.subjects), grade: p.grade, result: p.result, rank: p.rank };
    const doc = {
      academicYearId: exam.academicYearId,
      classId: enrollment.classId,
      division: enrollment.division,
      subjects: p.subjects,
      totals,
      attendance: p.attendance,
      teacherRemark: p.teacherRemark,
      updatedBy: actorId,
    };
    ops.push({
      updateOne: {
        filter: { studentId: student._id, examId: exam._id },
        update: { $set: doc, $setOnInsert: { status: 'draft', createdBy: actorId } },
        upsert: true,
      },
    });
    if (current) updated += 1;
    else inserted += 1;
  }

  for (let i = 0; i < ops.length; i += 500) await Result.bulkWrite(ops.slice(i, i + 500), { ordered: false });
  return { inserted, updated, failed };
}
