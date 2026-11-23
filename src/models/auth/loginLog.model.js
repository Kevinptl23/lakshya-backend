import { createSchema, createModel, ObjectId } from '../helpers.js';
import { PRINCIPAL_TYPES } from '../constants.js';

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

const loginLogSchema = createSchema(
  {
    principalId: { type: ObjectId }, // null when identifier did not match any account
    principalType: { type: String, enum: PRINCIPAL_TYPES, required: true },
    identifier: { type: String, trim: true }, // email / admission no. used
    success: { type: Boolean, required: true },
    reason: { type: String }, // e.g. INVALID_PASSWORD, ACCOUNT_LOCKED
    method: { type: String }, // password | otp | first_login
    ip: { type: String },
    userAgent: { type: String },
  },
  { collection: 'login_logs', timestamps: { createdAt: true, updatedAt: false } },
);

loginLogSchema.index({ principalId: 1, createdAt: -1 });
loginLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: ONE_YEAR_SECONDS });

const LoginLog = createModel('LoginLog', loginLogSchema);
export default LoginLog;
