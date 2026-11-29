import { Student, DownloadLog, Result, LeavingCertificate, Exam } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { badRequest, notFound } from '../../core/errors.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import { revokeSessions } from '../auth/auth.service.js';
import { lookupMaps, studentDTO } from '../students/students.service.js';

/** Everything here works ONLY on the logged-in student's own record (ctx.actor.id). */
const me = async (ctx) => {
  const student = await Student.findById(ctx.actor.id);
  if (!student) throw notFound('Account not found', 'ACCOUNT_NOT_FOUND');
  return student;
};

export async function getProfile(ctx) {
  const student = await me(ctx);
  const { portal, deletedAt, createdAt, updatedAt, extra, ...profile } = studentDTO(student.toObject(), await lookupMaps());
  return profile;
}

/**
 * Parents may correct their own email / phone. A changed email is marked "not verified"
 * (the school can see that in the admin panel). Names and relations are changed by the office only.
 */
export async function updateContacts(ctx, { guardians }) {
  const student = await me(ctx);
  const before = student.toObject();
  for (const change of guardians) {
    const g = student.guardians.find((x) => x.relation === change.relation);
    if (!g) throw badRequest(`No ${change.relation} is registered. Please contact the school office.`, 'GUARDIAN_NOT_FOUND');
    if (change.email !== undefined && change.email !== g.email) {
      g.email = change.email ?? undefined;
      g.emailVerified = false;
    }
    if (change.phone !== undefined && change.phone !== g.phone) {
      g.phone = change.phone ?? undefined;
      g.phoneVerified = false;
    }
  }
  await student.save();
  await audit(ctx, { action: 'student.portal_update_contacts', entity: 'Student', entityId: student._id, before: { guardians: before.guardians }, after: { guardians: student.guardians } });
  return getProfile(ctx);
}

export async function changePassword(ctx, { currentPassword, newPassword }) {
  const student = await Student.findById(ctx.actor.id).select('+auth.passwordHash');
  if (!student) throw notFound('Account not found', 'ACCOUNT_NOT_FOUND');
  if (!(await verifyPassword(student.auth?.passwordHash, currentPassword))) throw badRequest('Current password is incorrect', 'WRONG_PASSWORD');
  await Student.updateOne(
    { _id: student._id },
    { $set: { 'auth.passwordHash': await hashPassword(newPassword), 'auth.passwordSetAt': new Date() }, $inc: { 'auth.tokenVersion': 1 } },
  );
  const sessionsEnded = await revokeSessions({ id: student._id, type: 'student' }, { exceptFamilyId: ctx.actor.sessionId });
  return { message: 'Password changed. Other devices have been logged out.', sessionsEnded };
}

export async function setPreferences(ctx, { announcements }) {
  await Student.updateOne({ _id: ctx.actor.id }, { $set: { 'communicationPrefs.announcements': announcements } });
  return { announcements };
}

/** The student's own download history (results and certificates). */
export async function downloadHistory(ctx) {
  const logs = await DownloadLog.find({ principalId: ctx.actor.id, principalType: 'student' }).sort({ createdAt: -1 }).limit(100).lean();
  const resultIds = logs.filter((l) => l.documentType === 'result').map((l) => l.documentId);
  const lcIds = logs.filter((l) => l.documentType === 'lc').map((l) => l.documentId);
  const [results, lcs] = await Promise.all([
    Result.find({ _id: { $in: resultIds } }).select('examId document.refNo').lean(),
    LeavingCertificate.find({ _id: { $in: lcIds } }).select('serialNo').lean(),
  ]);
  const exams = new Map((await Exam.find({ _id: { $in: results.map((r) => r.examId) } }).setOptions({ withDeleted: true }).select('name').lean()).map((e) => [String(e._id), e.name]));
  const titles = new Map([
    ...results.map((r) => [String(r._id), `${exams.get(String(r.examId)) ?? 'Result'} (${r.document?.refNo ?? ''})`]),
    ...lcs.map((l) => [String(l._id), `Leaving certificate ${l.serialNo ?? ''}`]),
  ]);
  return logs.map((l) => ({ documentType: l.documentType, documentId: l.documentId, title: titles.get(String(l.documentId)) ?? null, at: l.createdAt }));
}
