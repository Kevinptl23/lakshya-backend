import { z } from 'zod';
import { email, password, personName, phone } from '../../core/validators.js';

const loginPassword = z.string().min(1, 'Password is required').max(200);
const admissionNo = z.string().trim().toUpperCase().min(1, 'Admission number is required').max(30);
const challengeId = z.string().min(10).max(200);
const code = z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code');
const isoDate = z.iso.date('Use the format YYYY-MM-DD');

export const staffLoginSchema = z.object({ email, password: loginPassword }).strict();

export const otpVerifySchema = z.object({ challengeId, code }).strict();

// ── Student ──
export const studentFirstLoginSchema = z.object({ admissionNo, dob: isoDate }).strict();
export const studentSetPasswordSchema = z.object({ setupToken: challengeId, password }).strict();
export const studentLoginSchema = z.object({ admissionNo, password: loginPassword }).strict();
export const studentOtpRequestSchema = z.object({ admissionNo }).strict();

// ── Alumni (multipart: fields may arrive as strings) ──
const currentYear = new Date().getFullYear();
export const alumniRegisterSchema = z
  .object({
    name: personName,
    email,
    password,
    phone: phone.optional(),
    batchYear: z.coerce.number().int().min(1950).max(currentYear + 1),
    lastClass: z.string().trim().max(40).optional(),
    city: z.string().trim().max(80).optional(),
    country: z.string().trim().max(80).optional(),
    profession: z.string().trim().max(100).optional(),
    organization: z.string().trim().max(150).optional(),
    linkedin: z.url().max(300).optional(),
  })
  .strict();
export const alumniLoginSchema = z.object({ email, password: loginPassword }).strict();
export const emailOnlySchema = z.object({ email }).strict();

// ── Visitor ──
export const visitorOtpRequestSchema = z.object({ email, name: personName.optional() }).strict();

// ── Password reset ──
export const forgotPasswordSchema = z
  .object({
    accountType: z.enum(['staff', 'student', 'alumni']),
    identifier: z.string().trim().min(1, 'Enter your email or admission number').max(254),
  })
  .strict();
export const resetPasswordSchema = z.object({ token: challengeId, password }).strict();
