import { createSchema, createModel, ObjectId } from '../helpers.js';
import { PRINCIPAL_TYPES } from '../constants.js';

/** Refresh-token session. Token is stored hashed; rotated on every refresh. */
const loginSessionSchema = createSchema(
  {
    principalId: { type: ObjectId, required: true, index: true },
    principalType: { type: String, enum: PRINCIPAL_TYPES, required: true },
    refreshTokenHash: { type: String, required: true, unique: true },
    familyId: { type: String, required: true, index: true }, // reuse detection → revoke family
    userAgent: { type: String },
    ip: { type: String },
    lastUsedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
  },
  { collection: 'login_sessions' },
);

// MongoDB removes the session automatically once expiresAt passes.
loginSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const LoginSession = createModel('LoginSession', loginSessionSchema);
export default LoginSession;
