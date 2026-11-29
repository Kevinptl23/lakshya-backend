import env from '../../config/env.js';
import { ok, created } from '../../core/http.js';
import * as authService from './auth.service.js';

export const REFRESH_COOKIE = 'refresh_token';

const cookieOptions = (expires) => ({
  httpOnly: true, // JavaScript in the browser cannot read it
  secure: env.isProd, // HTTPS only in production
  sameSite: 'strict',
  path: '/api/v1/auth', // only sent to auth routes
  expires,
});

const requestContext = (req) => ({ ip: req.ip, userAgent: req.get('user-agent') });

/** Logged in → set the refresh cookie. A 2FA step (no tokens yet) is returned as it is. */
const sendSession = (res, result) => {
  if (!result.refreshToken) return ok(res, result);
  const { refreshToken, refreshExpiresAt, ...data } = result;
  res.cookie(REFRESH_COOKIE, refreshToken, cookieOptions(refreshExpiresAt));
  return ok(res, data);
};

const body = (req) => req.valid.body;

// ── Staff ──
export const staffLogin = async (req, res) => sendSession(res, await authService.loginStaff(body(req), requestContext(req)));
export const staffVerifyOtp = async (req, res) =>
  sendSession(res, await authService.verifyStaffOtp(body(req), requestContext(req)));

// ── Student ──
export const studentFirstLogin = async (req, res) => ok(res, await authService.firstLogin(body(req), requestContext(req)));
export const studentSetPassword = async (req, res) =>
  sendSession(res, await authService.setFirstPassword(body(req), requestContext(req)));
export const studentLogin = async (req, res) => sendSession(res, await authService.loginStudent(body(req), requestContext(req)));
export const studentOtpRequest = async (req, res) => ok(res, await authService.requestStudentOtp(body(req)));
export const studentOtpVerify = async (req, res) =>
  sendSession(res, await authService.verifyStudentOtp(body(req), requestContext(req)));

// ── Alumni ──
export const alumniRegister = async (req, res) =>
  created(res, await authService.registerAlumni(body(req), req.file, requestContext(req)));
export const alumniVerifyEmail = async (req, res) => ok(res, await authService.verifyAlumniEmail(body(req)));
export const alumniResendVerification = async (req, res) => ok(res, await authService.resendAlumniVerification(body(req)));
export const alumniLogin = async (req, res) => sendSession(res, await authService.loginAlumni(body(req), requestContext(req)));

// ── Visitor ──
export const visitorOtpRequest = async (req, res) => ok(res, await authService.requestVisitorOtp(body(req)));
export const visitorOtpVerify = async (req, res) => ok(res, await authService.verifyVisitorOtp(body(req)));

// ── Password reset ──
export const forgotPassword = async (req, res) => ok(res, await authService.forgotPassword(body(req)));
export const resetPassword = async (req, res) => ok(res, await authService.resetPassword(body(req)));

// ── Sessions ──
export async function refresh(req, res) {
  try {
    return sendSession(res, await authService.refreshSession(req.cookies?.[REFRESH_COOKIE], requestContext(req)));
  } catch (err) {
    res.clearCookie(REFRESH_COOKIE, cookieOptions());
    throw err;
  }
}

export async function logout(req, res) {
  await authService.logout(req.cookies?.[REFRESH_COOKIE]);
  res.clearCookie(REFRESH_COOKIE, cookieOptions());
  return ok(res, { message: 'Logged out' });
}

export async function logoutAll(req, res) {
  const result = await authService.logoutAll(req.auth);
  res.clearCookie(REFRESH_COOKIE, cookieOptions());
  return ok(res, { message: 'Logged out from all devices', ...result });
}

export const me = async (req, res) => ok(res, await authService.getCurrentUser(req.auth));
