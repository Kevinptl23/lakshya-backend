import { unauthorized, conflict } from '../../core/errors.js';
import { Student, SchoolClass, AcademicYear } from '../../models/index.js';
import { hashPassword, fakeVerify } from '../../lib/password.js';
import { isoDay } from '../../lib/time.js';
import { maskEmail } from '../../lib/mask.js';
import { sendEmailToMany } from '../communication/email.service.js';
import { createSession, verifyPasswordWithLockout, registerFailedAttempt, writeLoginLog } from './session.service.js';
import { createChallenge, consumeChallenge, fakeChallenge, OTP_MINUTES } from './verification.service.js';

/**
 * Student portal login (one account per student, used by the parent too):
 *   First time:  admission no. + date of birth → setupToken → choose a password
 *   After that:  admission no. + password
 *   Or:          admission no. → code emailed to the guardian(s) → logged in
 */
const SETUP_MINUTES = 15;
const INVALID = 'Admission number or password is incorrect';

const findByAdmissionNo = (admissionNo) =>
  Student.findOne({ admissionNo }).select('+auth.passwordHash'); // all fields + the hidden password hash

const fullName = (s) => [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ');
const logBase = (identifier, ctx, method) => ({ principalType: 'student', identifier, method, ip: ctx.ip, userAgent: ctx.userAgent });

async function startSession(student, ctx) {
  const tokens = await createSession({ id: student._id }, 'student', ctx);
  return { ...tokens, user: await getStudentProfile(student._id) };
}

// ── First login ─────────────────────────────────────────────────────────────
export async function firstLogin({ admissionNo, dob }, ctx) {
  const log = logBase(admissionNo, ctx, 'first_login');
  const student = await findByAdmissionNo(admissionNo);
  const wrong = () => unauthorized('Admission number or date of birth is incorrect', 'INVALID_CREDENTIALS');

  if (!student) {
    await writeLoginLog({ ...log, success: false, reason: 'UNKNOWN_ADMISSION_NO' });
    throw wrong();
  }
  log.principalId = student._id;

  if (student.isLocked()) {
    await writeLoginLog({ ...log, success: false, reason: 'ACCOUNT_LOCKED' });
    throw unauthorized('Too many failed attempts. Please try again later.', 'ACCOUNT_LOCKED');
  }
  if (isoDay(student.dob) !== dob) {
    await registerFailedAttempt(Student, student._id, true);
    await writeLoginLog({ ...log, success: false, reason: 'WRONG_DOB' });
    throw wrong();
  }
  if (student.auth?.passwordHash) {
    throw conflict('A password is already set. Log in with it, or use "Forgot password".', 'PASSWORD_ALREADY_SET');
  }

  const { challengeId, expiresIn } = await createChallenge({
    purpose: 'student_setup',
    principalType: 'student',
    principalId: student._id,
    ttlMinutes: SETUP_MINUTES,
  });
  await writeLoginLog({ ...log, success: true, reason: 'SETUP_STARTED' });
  return { setupToken: challengeId, expiresIn, student: { name: fullName(student) } };
}

export async function setFirstPassword({ setupToken, password }, ctx) {
  const record = await consumeChallenge({ purpose: 'student_setup', challengeId: setupToken });
  const student = await Student.findById(record.principalId).select('+auth.passwordHash');
  if (!student) throw unauthorized('Account not found', 'ACCOUNT_NOT_FOUND');
  if (student.auth?.passwordHash) throw conflict('A password is already set', 'PASSWORD_ALREADY_SET');

  await Student.updateOne(
    { _id: student._id },
    {
      $set: {
        'auth.passwordHash': await hashPassword(password),
        'auth.passwordSetAt': new Date(),
        'auth.failedAttempts': 0,
        'auth.lockedUntil': null,
        'auth.lastLoginAt': new Date(),
      },
    },
  );
  await writeLoginLog({ ...logBase(student.admissionNo, ctx, 'first_login'), principalId: student._id, success: true });
  return startSession(student, ctx);
}

// ── Password login ──────────────────────────────────────────────────────────
export async function loginStudent({ admissionNo, password }, ctx) {
  const log = logBase(admissionNo, ctx, 'password');
  const student = await findByAdmissionNo(admissionNo);
  if (!student) {
    await fakeVerify(password);
    await writeLoginLog({ ...log, success: false, reason: 'UNKNOWN_ADMISSION_NO' });
    throw unauthorized(INVALID, 'INVALID_CREDENTIALS');
  }
  log.principalId = student._id;

  if (!student.auth?.passwordHash) {
    throw unauthorized('First time here? Use "First-time login" with the date of birth.', 'PASSWORD_NOT_SET');
  }
  await verifyPasswordWithLockout({ Model: Student, account: student, password, nested: true, log, invalidMessage: INVALID });
  await writeLoginLog({ ...log, success: true });
  return startSession(student, ctx);
}

// ── Login with a code sent to the guardian's email ──────────────────────────
const OTP_SENT_MESSAGE = 'If this admission number is registered, a code was sent to the parent email on record.';

export async function requestStudentOtp({ admissionNo }) {
  const student = await Student.findOne({ admissionNo }).select('firstName middleName lastName guardians');
  const emails = student?.guardianEmails() ?? [];
  if (!emails.length) return { ...fakeChallenge(), message: OTP_SENT_MESSAGE };

  const { challengeId, code, expiresIn } = await createChallenge({
    purpose: 'student_otp',
    principalType: 'student',
    principalId: student._id,
    withCode: true,
  });
  await sendEmailToMany(emails, {
    templateKey: 'login_otp',
    toType: 'guardian',
    toId: student._id,
    data: { name: fullName(student), code, minutes: OTP_MINUTES },
  });
  return { challengeId, expiresIn, message: OTP_SENT_MESSAGE, sentTo: emails.map(maskEmail) };
}

export async function verifyStudentOtp({ challengeId, code }, ctx) {
  const record = await consumeChallenge({ purpose: 'student_otp', challengeId, code });
  const student = await Student.findById(record.principalId);
  if (!student) throw unauthorized('Account not found', 'ACCOUNT_NOT_FOUND');
  await Student.updateOne({ _id: student._id }, { $set: { 'auth.lastLoginAt': new Date() } });
  await writeLoginLog({ ...logBase(student.admissionNo, ctx, 'otp'), principalId: student._id, success: true });
  return startSession(student, ctx);
}

// ── Profile summary (for /auth/me) ──────────────────────────────────────────
export async function getStudentProfile(id) {
  const s = await Student.findById(id).select('-auth.passwordHash').lean();
  if (!s) throw unauthorized('Account not found', 'ACCOUNT_NOT_FOUND');
  const [cls, year] = await Promise.all([
    s.current?.classId ? SchoolClass.findById(s.current.classId).select('name').lean() : null,
    s.current?.academicYearId ? AcademicYear.findById(s.current.academicYearId).select('label').lean() : null,
  ]);
  return {
    id: s._id,
    type: 'student',
    admissionNo: s.admissionNo,
    name: fullName(s),
    status: s.status,
    class: cls ? { id: cls._id, name: cls.name } : null,
    division: s.current?.division ?? null,
    rollNo: s.current?.rollNo ?? null,
    academicYear: year?.label ?? null,
    lastLoginAt: s.auth?.lastLoginAt ?? null,
  };
}
