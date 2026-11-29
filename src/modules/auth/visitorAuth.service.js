import { signAccessToken, accessTokenExpiresIn } from '../../lib/tokens.js';
import { sendEmail } from '../communication/email.service.js';
import { createChallenge, consumeChallenge, OTP_MINUTES } from './verification.service.js';

/**
 * Visitors (parents of new admissions, vendors...) have no account.
 * To book an appointment they confirm their email with a code and get a short-lived
 * "visitor" token: Authorization: Bearer <token> on POST /public/appointments.
 */
const VISITOR_TOKEN_TTL = '30m';

export async function requestVisitorOtp({ email, name }) {
  const { challengeId, code, expiresIn } = await createChallenge({
    purpose: 'visitor_otp',
    principalType: 'visitor',
    identifier: email,
    withCode: true,
  });
  await sendEmail({
    to: email,
    templateKey: 'email_verification',
    toType: 'visitor',
    data: { name: name || 'there', code, minutes: OTP_MINUTES },
  });
  return { challengeId, expiresIn, message: 'We sent a verification code to your email.' };
}

export async function verifyVisitorOtp({ challengeId, code }) {
  const record = await consumeChallenge({ purpose: 'visitor_otp', challengeId, code });
  const visitorToken = signAccessToken({ sub: record.identifier, typ: 'visitor', expiresIn: VISITOR_TOKEN_TTL });
  return { visitorToken, expiresIn: accessTokenExpiresIn(visitorToken), email: record.identifier };
}
