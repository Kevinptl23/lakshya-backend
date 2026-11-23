import { createSchema, createModel, subSchema, ObjectId, EMAIL_REGEX } from '../helpers.js';
import { ALUMNI_STATUS } from '../constants.js';

const alumniAuthSchema = subSchema({
  passwordHash: { type: String, select: false },
  failedAttempts: { type: Number, default: 0 },
  lockedUntil: { type: Date, default: null },
  tokenVersion: { type: Number, default: 0 },
  lastLoginAt: { type: Date },
});

const alumniSchema = createSchema(
  {
    studentId: { type: ObjectId, ref: 'Student' }, // linked if matched with student master
    name: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      match: EMAIL_REGEX,
    },
    phone: { type: String, trim: true },
    batchYear: { type: Number, required: true, min: 1900 }, // passing-out year
    lastClass: { type: String, trim: true },
    city: { type: String, trim: true },
    country: { type: String, trim: true, default: 'India' },
    profession: { type: String, trim: true },
    organization: { type: String, trim: true },
    linkedin: { type: String, trim: true },
    photoFileId: { type: ObjectId, ref: 'UploadedFile' },
    achievements: { type: String },
    bio: { type: String },
    privacy: {
      showEmail: { type: Boolean, default: false },
      showPhone: { type: Boolean, default: false },
      showCity: { type: Boolean, default: true },
      inDirectory: { type: Boolean, default: true },
    },
    interests: {
      mentorship: { type: Boolean, default: false },
      donation: { type: Boolean, default: false },
      volunteering: { type: Boolean, default: false },
    },
    communicationPrefs: { announcements: { type: Boolean, default: true } },
    emailVerified: { type: Boolean, default: false },
    status: { type: String, enum: ALUMNI_STATUS, default: 'pending' },
    approvedBy: { type: ObjectId, ref: 'StaffUser' },
    approvedAt: { type: Date },
    rejectionReason: { type: String },
    auth: { type: alumniAuthSchema, default: () => ({}) },
  },
  { collection: 'alumni', audit: true, softDelete: true },
);

alumniSchema.index({ status: 1, batchYear: 1 });
alumniSchema.index({ status: 1, city: 1 });
alumniSchema.index({ status: 1, profession: 1 });
alumniSchema.index({ studentId: 1 }, { sparse: true });
alumniSchema.index(
  { name: 'text', profession: 'text', organization: 'text', city: 'text' },
  { weights: { name: 5, organization: 2 } },
);

alumniSchema.methods.isLocked = function isLocked() {
  return Boolean(this.auth?.lockedUntil && this.auth.lockedUntil > new Date());
};

const Alumni = createModel('Alumni', alumniSchema);
export default Alumni;
