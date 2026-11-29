import { Result, LeavingCertificate, Student, Exam, AcademicYear, SchoolClass } from '../../models/index.js';
import { notFound } from '../../core/errors.js';
import { maskName } from '../../lib/mask.js';
import { isoDay } from '../../lib/time.js';

/**
 * Public check that a result card or leaving certificate is genuine.
 *   by QR code:          verifyByToken(token)
 *   by reference number: verifyByReference({ refNo, dob }) — the date of birth must match too
 * Only minimal information is shown (masked name, class, document date). Never marks or DOB.
 */
const NOT_FOUND = () => notFound('No document matches these details', 'DOCUMENT_NOT_FOUND');

async function describeResult(result) {
  const [student, exam, year, cls] = await Promise.all([
    Student.findById(result.studentId).setOptions({ withDeleted: true }).select('firstName middleName lastName dob').lean(),
    Exam.findById(result.examId).setOptions({ withDeleted: true }).select('name').lean(),
    AcademicYear.findById(result.academicYearId).select('label').lean(),
    SchoolClass.findById(result.classId).select('name').lean(),
  ]);
  return {
    student,
    view: {
      documentType: 'result',
      valid: result.status === 'published',
      status: result.status === 'published' ? 'valid' : 'withdrawn',
      refNo: result.document.refNo,
      studentName: maskName([student?.firstName, student?.middleName, student?.lastName].filter(Boolean).join(' ')),
      className: cls?.name ?? null,
      title: `${exam?.name ?? 'Result'} ${year?.label ?? ''}`.trim(),
      issuedOn: isoDay(result.publishedAt),
    },
  };
}

async function describeLc(lc) {
  const [student, year] = await Promise.all([
    Student.findById(lc.studentId).setOptions({ withDeleted: true }).select('firstName middleName lastName dob').lean(),
    AcademicYear.findById(lc.academicYearId).select('label').lean(),
  ]);
  const status = lc.status === 'issued' ? 'valid' : lc.status === 'superseded' ? 'superseded' : 'withdrawn';
  return {
    student,
    view: {
      documentType: 'leaving_certificate',
      valid: status === 'valid',
      status, // "superseded" = a newer duplicate copy replaced it
      refNo: lc.refNo,
      studentName: maskName([student?.firstName, student?.middleName, student?.lastName].filter(Boolean).join(' ')),
      className: lc.data?.lastClass ?? null,
      title: `Leaving Certificate ${year?.label ?? ''}`.trim(),
      copyNo: lc.copyNo,
      issuedOn: isoDay(lc.issuedAt),
    },
  };
}

export async function verifyByToken(token) {
  const result = await Result.findOne({ 'document.verifyToken': token }).lean();
  if (result) return (await describeResult(result)).view;
  const lc = await LeavingCertificate.findOne({ verifyToken: token }).lean();
  if (lc) return (await describeLc(lc)).view;
  throw NOT_FOUND();
}

export async function verifyByReference({ refNo, dob }) {
  const ref = refNo.trim().toUpperCase();
  const found = ref.startsWith('RES-')
    ? await Result.findOne({ 'document.refNo': ref }).lean().then((r) => r && describeResult(r))
    : await LeavingCertificate.findOne({ refNo: ref }).lean().then((l) => l && describeLc(l));
  // Same answer for "wrong number" and "wrong date of birth"
  if (!found || isoDay(found.student?.dob) !== dob) throw NOT_FOUND();
  return found.view;
}
