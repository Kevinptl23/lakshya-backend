import { unauthorized } from '../../core/errors.js';
import { getStaffProfile } from './staffAuth.service.js';
import { getStudentProfile } from './studentAuth.service.js';
import { getAlumniProfile } from './alumniAuth.service.js';

// One import point for the auth module. Each kind of account has its own file:
//   session.service.js       sessions, refresh, logout, lockout rules
//   staffAuth.service.js     staff login + 2FA
//   studentAuth.service.js   student first login, password login, OTP login
//   alumniAuth.service.js    alumni registration, email verification, login
//   visitorAuth.service.js   visitor email code → booking token
//   passwordReset.service.js forgot / reset password
export * from './session.service.js';
export { loginStaff, verifyStaffOtp, getStaffProfile } from './staffAuth.service.js';
export { firstLogin, setFirstPassword, loginStudent, requestStudentOtp, verifyStudentOtp, getStudentProfile } from './studentAuth.service.js';
export { registerAlumni, verifyAlumniEmail, resendAlumniVerification, loginAlumni, getAlumniProfile } from './alumniAuth.service.js';
export { requestVisitorOtp, verifyVisitorOtp } from './visitorAuth.service.js';
export { forgotPassword, resetPassword } from './passwordReset.service.js';

const profileLoaders = { staff: getStaffProfile, student: getStudentProfile, alumni: getAlumniProfile };

export async function getCurrentUser({ id, type }) {
  const load = profileLoaders[type];
  if (!load) throw unauthorized('Unsupported account type', 'UNSUPPORTED_ACCOUNT');
  return load(id);
}
