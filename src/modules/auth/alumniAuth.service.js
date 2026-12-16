import env from '../../config/env.js';
import { unauthorized, forbidden } from '../../core/errors.js';
import { Alumni, UploadedFile } from '../../models/index.js';
import { hashPassword, fakeVerify } from '../../lib/password.js';
import { saveUploadedFile } from '../media/file.service.js';
import { sendEmail } from '../communication/email.service.js';
import { createSession, verifyPasswordWithLockout, writeLoginLog } from './session.service.js';
import { createChallenge, consumeChallenge, fakeChallenge, OTP_MINUTES } from './verification.service.js';

/**
 * Alumni accounts:
 *   register → code emailed → verify email → school approves → can log in
 * The register response is the same whether or not the email is already used,
 * so nobody can find out who has an account.
 */
const REGISTERED_MESSAGE = 'Please check your email for a verification code.';
const INVALID = 'Invalid email or password';

async function sendVerificationCode(alumni) {
  const { challengeId, code, expiresIn } = await createChallenge({
    purpose: 'alumni_email',
    principalType: 'alumni',
    principalId: alumni._id,
    withCode: true,
  });
  await sendEmail({
    to: alumni.email,
    templateKey: 'email_verification',
    toType: 'alumni',
    toId: alumni._id,
    data: { name: alumni.name, code, minutes: OTP_MINUTES },
  });
  return { challengeId, expiresIn };
}

export async function registerAlumni({ password, ...data }, photo, ctx) {
  const existing = await Alumni.findOne({ email: data.email }).setOptions({ withDeleted: true }).select('name email emailVerified');
  if (existing) {
    if (!existing.emailVerified) return { ...(await sendVerificationCode(existing)), message: REGISTERED_MESSAGE };
    await sendEmail({
      to: existing.email,
      templateKey: 'account_exists',
      toType: 'alumni',
      toId: existing._id,
      data: { name: existing.name, loginUrl: `${env.APP_URL}/alumni/login`, forgotUrl: `${env.PORTAL_URL}/forgot-password?type=alumni` },
      idempotencyKey: `account-exists:${existing._id}:${new Date().toISOString().slice(0, 13)}`, // at most once an hour
    });
    return { ...fakeChallenge(), message: REGISTERED_MESSAGE };
  }

  const alumni = await Alumni.create({ ...data, auth: { passwordHash: await hashPassword(password) } });
  if (photo) {
    const file = await saveUploadedFile(photo, {
      visibility: 'private',
      folder: 'alumni',
      owner: { type: 'Alumni', id: alumni._id },
      uploadedBy: { id: alumni._id, type: 'alumni' },
    });
    await Alumni.updateOne({ _id: alumni._id }, { $set: { photoFileId: file._id } });
  }
  await writeLoginLog({ principalType: 'alumni', principalId: alumni._id, identifier: alumni.email, method: 'register', success: true, ip: ctx.ip, userAgent: ctx.userAgent });
  return { ...(await sendVerificationCode(alumni)), message: REGISTERED_MESSAGE };
}

export async function verifyAlumniEmail({ challengeId, code }) {
  const record = await consumeChallenge({ purpose: 'alumni_email', challengeId, code });
  await Alumni.updateOne({ _id: record.principalId }, { $set: { emailVerified: true } });
  return { message: 'Email verified. The school will review your registration and email you once it is approved.' };
}

export async function resendAlumniVerification({ email }) {
  const alumni = await Alumni.findOne({ email }).select('name email emailVerified');
  if (!alumni || alumni.emailVerified) return { ...fakeChallenge(), message: REGISTERED_MESSAGE };
  return { ...(await sendVerificationCode(alumni)), message: REGISTERED_MESSAGE };
}

export async function loginAlumni({ email, password }, ctx) {
  const log = { principalType: 'alumni', identifier: email, method: 'password', ip: ctx.ip, userAgent: ctx.userAgent };
  const alumni = await Alumni.findOne({ email }).select('+auth.passwordHash');
  if (!alumni) {
    await fakeVerify(password);
    await writeLoginLog({ ...log, success: false, reason: 'UNKNOWN_EMAIL' });
    throw unauthorized(INVALID, 'INVALID_CREDENTIALS');
  }
  log.principalId = alumni._id;
  await verifyPasswordWithLockout({ Model: Alumni, account: alumni, password, nested: true, log, invalidMessage: INVALID });

  const refuse = async (reason, error) => {
    await writeLoginLog({ ...log, success: false, reason });
    throw error;
  };
  if (!alumni.emailVerified) await refuse('EMAIL_NOT_VERIFIED', forbidden('Please verify your email first', 'EMAIL_NOT_VERIFIED'));
  if (alumni.status === 'pending') await refuse('ACCOUNT_PENDING', forbidden('Your registration is waiting for approval by the school', 'ACCOUNT_PENDING'));
  if (alumni.status !== 'approved') await refuse('ACCOUNT_DISABLED', forbidden('Your account is not active. Please contact the school.', 'ACCOUNT_DISABLED'));

  await writeLoginLog({ ...log, success: true });
  const tokens = await createSession({ id: alumni._id }, 'alumni', ctx);
  return { ...tokens, user: await getAlumniProfile(alumni._id) };
}

export async function getAlumniProfile(id) {
  const a = await Alumni.findById(id).select('-auth').lean();
  if (!a) throw unauthorized('Account not found', 'ACCOUNT_NOT_FOUND');
  const photo = a.photoFileId ? await UploadedFile.exists({ _id: a.photoFileId }) : null;
  return {
    id: a._id,
    type: 'alumni',
    name: a.name,
    email: a.email,
    batchYear: a.batchYear,
    status: a.status,
    hasPhoto: Boolean(photo),
  };
}
