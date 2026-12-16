import env from '../../config/env.js';
import { badRequest } from '../../core/errors.js';
import { StaffUser, Student, Alumni } from '../../models/index.js';
import { hashPassword } from '../../lib/password.js';
import { sendEmail, sendEmailToMany } from '../communication/email.service.js';
import { createChallenge, consumeChallenge } from './verification.service.js';
import { revokeSessions } from './session.service.js';

/**
 * "Forgot password" for staff, students and alumni.
 *   forgot: always answers the same, so nobody can test which accounts exist.
 *   reset:  single-use link (30 min) → new password → logged out everywhere.
 */
const RESET_MINUTES = 30;
const FORGOT_MESSAGE = 'If an account exists, we have sent a password reset link to the registered email.';

// How to find each kind of account and where its password lives.
const ACCOUNTS = {
  staff: {
    Model: StaffUser,
    find: (identifier) => StaffUser.findOne({ email: identifier.toLowerCase(), status: 'active' }).select('name email'),
    emails: (u) => [u.email],
    name: (u) => u.name,
    passwordUpdate: (hash) => ({ $set: { passwordHash: hash, passwordChangedAt: new Date(), failedAttempts: 0, lockedUntil: null }, $inc: { tokenVersion: 1 } }),
  },
  student: {
    Model: Student,
    find: (identifier) => Student.findOne({ admissionNo: identifier.toUpperCase() }).select('firstName lastName guardians'),
    emails: (s) => s.guardianEmails(),
    name: (s) => [s.firstName, s.lastName].filter(Boolean).join(' '),
    passwordUpdate: (hash) => ({
      $set: { 'auth.passwordHash': hash, 'auth.passwordSetAt': new Date(), 'auth.failedAttempts': 0, 'auth.lockedUntil': null },
      $inc: { 'auth.tokenVersion': 1 },
    }),
  },
  alumni: {
    Model: Alumni,
    find: (identifier) => Alumni.findOne({ email: identifier.toLowerCase(), emailVerified: true }).select('name email'),
    emails: (a) => [a.email],
    name: (a) => a.name,
    passwordUpdate: (hash) => ({ $set: { 'auth.passwordHash': hash, 'auth.failedAttempts': 0, 'auth.lockedUntil': null }, $inc: { 'auth.tokenVersion': 1 } }),
  },
};

export async function forgotPassword({ accountType, identifier }) {
  const config = ACCOUNTS[accountType];
  const account = await config.find(identifier.trim());
  const emails = account ? config.emails(account) : [];
  if (!emails.length) return { message: FORGOT_MESSAGE };

  const { challengeId } = await createChallenge({
    purpose: 'password_reset',
    principalType: accountType,
    principalId: account._id,
    ttlMinutes: RESET_MINUTES,
  });
  const resetUrl = `${env.PORTAL_URL}/reset-password?type=${accountType}&token=${encodeURIComponent(challengeId)}`;
  const options = {
    templateKey: 'password_reset',
    toType: accountType === 'student' ? 'guardian' : accountType,
    toId: account._id,
    data: { name: config.name(account), resetUrl, minutes: RESET_MINUTES },
  };
  if (emails.length === 1) await sendEmail({ ...options, to: emails[0] });
  else await sendEmailToMany(emails, options);
  return { message: FORGOT_MESSAGE };
}

export async function resetPassword({ token, password }) {
  const record = await consumeChallenge({ purpose: 'password_reset', challengeId: token });
  const config = ACCOUNTS[record.principalType];
  if (!config) throw badRequest('This reset link is not valid', 'OTP_INVALID');

  const { matchedCount } = await config.Model.updateOne({ _id: record.principalId }, config.passwordUpdate(await hashPassword(password)));
  if (!matchedCount) throw badRequest('This account no longer exists', 'ACCOUNT_NOT_FOUND');

  const sessionsEnded = await revokeSessions({ id: record.principalId, type: record.principalType });
  return { message: 'Your password has been changed. Please log in with the new password.', sessionsEnded };
}
