import { createSchema, createModel, ObjectId } from '../helpers.js';
import { PRINCIPAL_TYPES } from '../constants.js';

export const VERIFICATION_PURPOSES = [
  'staff_2fa', // second login step for staff with 2FA on
  'student_otp', // student login with a code sent to the guardian's email
  'student_setup', // first login: admission no. + DOB verified → may set a password
  'alumni_email', // alumni confirms their email after registering
  'visitor_otp', // visitor confirms their email before booking an appointment
  'password_reset', // "forgot password" link
];

/**
 * One-time codes and links. Only HASHES are stored:
 * - challengeHash: hash of the long random token the client holds (in a link or returned by the API)
 * - codeHash:      keyed hash of the 6-digit code sent by email (if the flow has one)
 * MongoDB deletes the document automatically when it expires.
 */
const verificationCodeSchema = createSchema(
  {
    purpose: { type: String, enum: VERIFICATION_PURPOSES, required: true },
    principalType: { type: String, enum: [...PRINCIPAL_TYPES, 'visitor'] },
    principalId: { type: ObjectId },
    identifier: { type: String, trim: true, lowercase: true }, // email / admission no.
    challengeHash: { type: String, required: true, unique: true },
    codeHash: { type: String },
    attempts: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
    consumedAt: { type: Date, default: null },
  },
  { collection: 'verification_codes', timestamps: { createdAt: true, updatedAt: false } },
);

verificationCodeSchema.index({ purpose: 1, principalId: 1 });
verificationCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const VerificationCode = createModel('VerificationCode', verificationCodeSchema);
export default VerificationCode;
