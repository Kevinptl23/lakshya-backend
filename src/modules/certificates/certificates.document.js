import { LeavingCertificate, Student } from '../../models/index.js';
import { renderLcPdf } from '../../lib/pdf.js';
import { formatDate } from '../../lib/time.js';
import storage from '../../lib/storage.js';
import { schoolInfo } from '../settings/settings.service.js';
import { verifyUrl } from '../results/results.document.js';

/** Job "lc.pdf": makes the PDF of an issued, generated certificate (once). */
export async function generateLcDocument({ lcId }) {
  const lc = await LeavingCertificate.findById(lcId);
  if (!lc || lc.status !== 'issued' || lc.source !== 'generated') return null;
  if (lc.fileKey) return { fileKey: lc.fileKey };

  const [student, school] = await Promise.all([Student.findById(lc.studentId).setOptions({ withDeleted: true }).lean(), schoolInfo()]);
  const tz = school.timezone;
  const pdf = await renderLcPdf({
    school,
    student: {
      name: [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' '),
      grNo: student.grNo,
      dob: formatDate(student.dob, 'UTC'),
      admissionDate: formatDate(student.admissionDate, 'UTC'),
      ...student.extra,
    },
    lc: {
      ...lc.toObject(),
      data: { ...lc.toObject().data, dateOfLeaving: formatDate(lc.data?.dateOfLeaving, 'UTC') },
      issuedAt: formatDate(lc.issuedAt, tz),
    },
    refNo: lc.refNo,
    verifyUrl: verifyUrl(lc.verifyToken),
  });
  const fileKey = await storage.put(pdf, { visibility: 'private', folder: 'certificates', ext: 'pdf', contentType: 'application/pdf' });
  await LeavingCertificate.updateOne({ _id: lc._id, fileKey: { $exists: false } }, { $set: { fileKey } });
  return { fileKey };
}
