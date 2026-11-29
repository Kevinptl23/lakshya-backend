import { VerificationCode } from '../../models/index.js';
import { badRequest } from '../../core/errors.js';
import { hashToken } from '../../lib/tokens.js';
import { hmacHash, hashesEqual, randomCode, randomToken } from '../../lib/signing.js';

/**
 * One-time challenges (OTP codes and single-use links).
 *
 *   const { challengeId, code } = await createChallenge({ purpose: 'staff_2fa', principalId, withCode: true })
 *   → email the code, give challengeId to the client
 *   const record = await consumeChallenge({ purpose: 'staff_2fa', challengeId, code })
 *
 * - A challenge works once. A new one for the same person replaces the old one.
 * - Codes: 5 wrong tries and the challenge is burned.
 */
export const OTP_MINUTES = 10;
export const MAX_CODE_ATTEMPTS = 5;

const codeHash = (challengeHash, code) => hmacHash('otp', `${challengeHash}:${code}`);

const invalid = () => badRequest('The code is wrong or has expired. Please request a new one.', 'OTP_INVALID');

export async function createChallenge({ purpose, principalType, principalId, identifier, withCode = false, ttlMinutes = OTP_MINUTES }) {
  const challengeId = randomToken();
  const challengeHash = hashToken(challengeId);
  const code = withCode ? randomCode() : undefined;

  // Only the newest challenge for the same person and purpose stays valid.
  const owner = principalId ? { principalId } : { identifier };
  await VerificationCode.updateMany({ purpose, ...owner, consumedAt: null }, { $set: { consumedAt: new Date() } });

  await VerificationCode.create({
    purpose,
    principalType,
    principalId,
    identifier,
    challengeHash,
    codeHash: code ? codeHash(challengeHash, code) : undefined,
    expiresAt: new Date(Date.now() + ttlMinutes * 60000),
  });
  return { challengeId, code, expiresIn: ttlMinutes * 60 };
}

/** A challenge id that looks real but matches nothing (so responses don't reveal whether an account exists). */
export const fakeChallenge = (ttlMinutes = OTP_MINUTES) => ({ challengeId: randomToken(), expiresIn: ttlMinutes * 60 });

/** Check and use up a challenge. Returns the record (principalId, identifier...). */
export async function consumeChallenge({ purpose, challengeId, code }) {
  if (typeof challengeId !== 'string' || challengeId.length > 200) throw invalid();
  const challengeHash = hashToken(challengeId);
  const record = await VerificationCode.findOne({ purpose, challengeHash, consumedAt: null });
  if (!record || record.expiresAt <= new Date()) throw invalid();

  if (record.codeHash) {
    if (!code || !hashesEqual(record.codeHash, codeHash(challengeHash, code))) {
      const attempts = record.attempts + 1;
      await VerificationCode.updateOne(
        { _id: record._id },
        { $set: { attempts, ...(attempts >= MAX_CODE_ATTEMPTS ? { consumedAt: new Date() } : {}) } },
      );
      throw attempts >= MAX_CODE_ATTEMPTS
        ? badRequest('Too many wrong codes. Please request a new one.', 'OTP_EXPIRED')
        : invalid();
    }
  }

  // Mark as used atomically, so two parallel requests cannot both succeed.
  const used = await VerificationCode.findOneAndUpdate(
    { _id: record._id, consumedAt: null },
    { $set: { consumedAt: new Date() } },
    { new: true },
  ).lean();
  if (!used) throw invalid();
  return used;
}
