import { Router } from 'express';
import validate from '../../core/middlewares/validate.js';
import authenticate from '../../core/middlewares/authenticate.js';
import rateLimit from '../../core/middlewares/rateLimit.js';
import captcha from '../../core/middlewares/captcha.js';
import upload from '../../core/middlewares/upload.js';
import * as v from './auth.validation.js';
import * as c from './auth.controller.js';

const router = Router();

const FIFTEEN_MIN = 15 * 60;
const field = (name) => (req) => `${req.ip}:${String(req.body?.[name] ?? '').toLowerCase()}`;

// Login: per IP + account stops guessing one password; per IP stops one machine trying many accounts.
const loginPerIp = rateLimit({ name: 'login-ip', points: 50, duration: FIFTEEN_MIN });
const loginPer = (name) => rateLimit({ name: `login-${name}`, points: 10, duration: FIFTEEN_MIN, key: field(name) });
// Sending codes / emails: 3 per 10 minutes per address, 20 per IP.
const sendPerIp = rateLimit({ name: 'send-ip', points: 20, duration: 10 * 60 });
const sendPer = (name) => rateLimit({ name: `send-${name}`, points: 3, duration: 10 * 60, key: (req) => String(req.body?.[name] ?? '').toLowerCase() });
// Checking codes / tokens
const verifyPerIp = rateLimit({ name: 'verify-ip', points: 30, duration: FIFTEEN_MIN });
const refreshPerIp = rateLimit({ name: 'refresh-ip', points: 120, duration: FIFTEEN_MIN });

// ── Staff ──
router.post('/staff/login', loginPerIp, loginPer('email'), validate({ body: v.staffLoginSchema }), c.staffLogin);
router.post('/staff/verify-otp', verifyPerIp, validate({ body: v.otpVerifySchema }), c.staffVerifyOtp);

// ── Student / parent ──
router.post('/student/first-login', loginPerIp, loginPer('admissionNo'), validate({ body: v.studentFirstLoginSchema }), c.studentFirstLogin);
router.post('/student/set-password', verifyPerIp, validate({ body: v.studentSetPasswordSchema }), c.studentSetPassword);
router.post('/student/login', loginPerIp, loginPer('admissionNo'), validate({ body: v.studentLoginSchema }), c.studentLogin);
router.post('/student/otp/request', sendPerIp, sendPer('admissionNo'), validate({ body: v.studentOtpRequestSchema }), c.studentOtpRequest);
router.post('/student/otp/verify', verifyPerIp, validate({ body: v.otpVerifySchema }), c.studentOtpVerify);

// ── Alumni ──
router.post(
  '/alumni/register',
  sendPerIp,
  upload('image', { field: 'photo' }),
  captcha(),
  validate({ body: v.alumniRegisterSchema }),
  c.alumniRegister,
);
router.post('/alumni/verify-email', verifyPerIp, validate({ body: v.otpVerifySchema }), c.alumniVerifyEmail);
router.post('/alumni/resend-verification', sendPerIp, sendPer('email'), validate({ body: v.emailOnlySchema }), c.alumniResendVerification);
router.post('/alumni/login', loginPerIp, loginPer('email'), validate({ body: v.alumniLoginSchema }), c.alumniLogin);

// ── Visitor (appointment booking without an account) ──
router.post('/visitor/otp/request', sendPerIp, sendPer('email'), captcha(), validate({ body: v.visitorOtpRequestSchema }), c.visitorOtpRequest);
router.post('/visitor/otp/verify', verifyPerIp, validate({ body: v.otpVerifySchema }), c.visitorOtpVerify);

// ── Password reset (staff, student, alumni) ──
router.post('/forgot-password', sendPerIp, sendPer('identifier'), validate({ body: v.forgotPasswordSchema }), c.forgotPassword);
router.post('/reset-password', verifyPerIp, validate({ body: v.resetPasswordSchema }), c.resetPassword);

// ── Sessions ──
router.post('/refresh', refreshPerIp, c.refresh);
router.post('/logout', c.logout);
router.post('/logout-all', authenticate('staff', 'student', 'alumni'), c.logoutAll);
router.get('/me', authenticate('staff', 'student', 'alumni'), c.me);

export default router;
