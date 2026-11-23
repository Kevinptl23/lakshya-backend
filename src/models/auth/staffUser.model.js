import { createSchema, createModel, ObjectId, EMAIL_REGEX } from '../helpers.js';
import { STAFF_STATUS } from '../constants.js';

const staffUserSchema = createSchema(
  {
    name: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: EMAIL_REGEX,
    },
    phone: { type: String, trim: true },
    passwordHash: { type: String, required: true, select: false },
    roleId: { type: ObjectId, ref: 'Role', required: true, index: true },
    status: { type: String, enum: STAFF_STATUS, default: 'active' },
    twoFactorEnabled: { type: Boolean, default: false },
    failedAttempts: { type: Number, default: 0, select: false },
    lockedUntil: { type: Date, default: null, select: false },
    tokenVersion: { type: Number, default: 0 },
    lastLoginAt: { type: Date },
    passwordChangedAt: { type: Date },
  },
  { collection: 'staff_users', audit: true, softDelete: true },
);

staffUserSchema.methods.isLocked = function isLocked() {
  return Boolean(this.lockedUntil && this.lockedUntil > new Date());
};

const StaffUser = createModel('StaffUser', staffUserSchema);
export default StaffUser;
