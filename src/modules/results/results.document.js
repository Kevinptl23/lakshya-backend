import env from '../../config/env.js';
import { Result, Student, Exam, AcademicYear, SchoolClass, SequenceCounter } from '../../models/index.js';
import { renderResultPdf } from '../../lib/pdf.js';
import { randomToken } from '../../lib/signing.js';
import storage from '../../lib/storage.js';
import { schoolInfo } from '../settings/settings.service.js';

/**
 * Result card PDF with QR code. Generated in the background when an exam is published
 * (so result day does not overload the server) and on demand if it is missing.
 * The reference number and verification token are created once and never change.
 */
export const verifyUrl = (token) => `${env.PORTAL_URL}/verify/${token}`;

export async function generateResultDocument({ resultId }) {
  const result = await Result.findById(resultId);
  if (!result || result.status !== 'published') return null;
  if (result.document?.fileKey) return result.document;

  const [student, exam, year, cls, school] = await Promise.all([
    Student.findById(result.studentId).setOptions({ withDeleted: true }).lean(),
    Exam.findById(result.examId).setOptions({ withDeleted: true }).lean(),
    AcademicYear.findById(result.academicYearId).lean(),
    SchoolClass.findById(result.classId).lean(),
    schoolInfo(),
  ]);

  const refNo = result.document?.refNo ?? (await SequenceCounter.nextFormatted(`result:${year.label}`, `RES-${year.label.slice(0, 4)}`));
  const verifyToken = result.document?.verifyToken ?? randomToken(18);
  // Save the reference first, so a retry after a crash reuses the same number.
  if (!result.document?.refNo) {
    await Result.updateOne({ _id: result._id }, { $set: { 'document.refNo': refNo, 'document.verifyToken': verifyToken } });
  }

  const enrollment = student.current?.academicYearId?.equals(result.academicYearId)
    ? student.current
    : student.history?.find((h) => h.academicYearId.equals(result.academicYearId));

  const pdf = await renderResultPdf({
    school,
    student: { name: [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' '), admissionNo: student.admissionNo },
    exam: { name: exam.name, academicYear: year.label },
    result: { ...result.toObject(), className: cls?.name ?? '', rollNo: enrollment?.rollNo },
    refNo,
    verifyUrl: verifyUrl(verifyToken),
  });
  const fileKey = await storage.put(pdf, { visibility: 'private', folder: 'results', ext: 'pdf', contentType: 'application/pdf' });

  const document = { fileKey, refNo, verifyToken, generatedAt: new Date() };
  await Result.updateOne({ _id: result._id }, { $set: { document } });
  return document;
}

/** After an edit the PDF must be made again (the reference number and QR stay the same). */
export async function discardResultPdf(result) {
  const key = result.document?.fileKey;
  if (!key) return;
  await Result.updateOne({ _id: result._id }, { $unset: { 'document.fileKey': 1, 'document.generatedAt': 1 } });
  await storage.remove(key).catch(() => {});
}
