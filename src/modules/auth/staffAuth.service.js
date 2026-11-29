import { unauthorized } from '../../core/errors.js';
import { StaffUser, Role } from '../../models/index.js';
import { fakeVerify } from '../../lib/password.js';
import { sendEmail } from '../communication/email.service.js';
import { createSession, verifyPasswordWithLockout, writeLoginLog } from './session.service.js';
import { createChallenge, consumeChallenge, OTP_MINUTES } from './verification.service.js';

const INVALID = 'Invalid email or password';

/**
 * Step 1: email + password.
 * Without 2FA → logged in. With 2FA → { twoFactorRequired: true, challengeId } and a code is emailed.
 */
export async function loginStaff({ email, password }, ctx) {
  const log = { principalType: 'staff', identifier: email, method: 'password', ip: ctx.ip, userAgent: ctx.userAgent };

  const user = await StaffUser.findOne({ email }).select('+passwordHash +failedAttempts +lockedUntil');
  if (!user) {
    await fakeVerify(password);
    await writeLoginLog({ ...log, success: false, reason: 'UNKNOWN_EMAIL' });
    throw unauthorized(INVALID, 'INVALID_CREDENTIALS');
  }
  log.principalId = user._id;

  await verifyPasswordWithLockout({ Model: StaffUser, account: user, password, nested: false, log, invalidMessage: INVALID });

  // Checked after the password so a disabled account doesn't reveal itself to guessers.
  if (user.status !== 'active') {
    await writeLoginLog({ ...log, success: false, reason: 'ACCOUNT_DISABLED' });
    throw unauthorized('Your account is disabled. Please contact the administrator.', 'ACCOUNT_DISABLED');
  }

  if (user.twoFactorEnabled) {
    const { challengeId, code, expiresIn } = await createChallenge({
      purpose: 'staff_2fa',
      principalType: 'staff',
      principalId: user._id,
      withCode: true,
    });
    await sendEmail({
      to: user.email,
      templateKey: 'staff_login_otp',
      toType: 'staff',
      toId: user._id,
      data: { name: user.name, code, minutes: OTP_MINUTES },
    });
    await writeLoginLog({ ...log, success: true, reason: 'OTP_SENT' });
    return { twoFactorRequired: true, challengeId, expiresIn };
  }

  await writeLoginLog({ ...log, success: true });
  return finishLogin(user, ctx);
}

/** Step 2 (only with 2FA): the code from the email. */
export async function verifyStaffOtp({ challengeId, code }, ctx) {
  const record = await consumeChallenge({ purpose: 'staff_2fa', challengeId, code });
  const user = await StaffUser.findById(record.principalId);
  if (!user || user.status !== 'active') throw unauthorized('Your account is not active', 'ACCOUNT_DISABLED');

  await writeLoginLog({ principalType: 'staff', principalId: user._id, identifier: user.email, method: 'otp', success: true, ip: ctx.ip, userAgent: ctx.userAgent });
  return finishLogin(user, ctx);
}

async function finishLogin(user, ctx) {
  const tokens = await createSession({ id: user._id, roleId: user.roleId }, 'staff', ctx);
  return { ...tokens, user: await getStaffProfile(user._id) };
}

export async function getStaffProfile(id) {
  const user = await StaffUser.findById(id)
    .select('name email phone roleId status twoFactorEnabled lastLoginAt createdAt')
    .lean();
  if (!user) throw unauthorized('Account not found', 'ACCOUNT_NOT_FOUND');

  const role = await Role.findById(user.roleId).select('name label permissions').lean();
  return {
    id: user._id,
    type: 'staff',
    name: user.name,
    email: user.email,
    phone: user.phone ?? null,
    status: user.status,
    role: role ? { id: role._id, name: role.name, label: role.label } : null,
    permissions: role?.permissions ?? [],
    twoFactorEnabled: user.twoFactorEnabled,
    lastLoginAt: user.lastLoginAt ?? null,
  };
}
