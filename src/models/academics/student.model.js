import { createSchema, createModel, subSchema, ObjectId, EMAIL_REGEX } from '../helpers.js';
import { GENDERS, STUDENT_STATUS, PROMOTION_RESULT, GUARDIAN_RELATIONS } from '../constants.js';

const enrollmentSchema = subSchema({
  academicYearId: { type: ObjectId, ref: 'AcademicYear', required: true },
  classId: { type: ObjectId, ref: 'SchoolClass', required: true },
  division: { type: String, trim: true, uppercase: true },
  rollNo: { type: String, trim: true },
});

const historySchema = subSchema({
  academicYearId: { type: ObjectId, ref: 'AcademicYear', required: true },
  classId: { type: ObjectId, ref: 'SchoolClass', required: true },
  division: { type: String, trim: true, uppercase: true },
  rollNo: { type: String, trim: true },
  result: { type: String, enum: PROMOTION_RESULT },
});

const guardianSchema = subSchema({
  relation: { type: String, enum: GUARDIAN_RELATIONS, required: true },
  name: { type: String, required: true, trim: true },
  email: { type: String, trim: true, lowercase: true, match: EMAIL_REGEX },
  phone: { type: String, trim: true },
  emailVerified: { type: Boolean, default: false },
  phoneVerified: { type: Boolean, default: false },
  isPrimary: { type: Boolean, default: false },
});

const studentAuthSchema = subSchema({
  passwordHash: { type: String, select: false },
  passwordSetAt: { type: Date },
  failedAttempts: { type: Number, default: 0 },
  lockedUntil: { type: Date, default: null },
  tokenVersion: { type: Number, default: 0 },
  lastLoginAt: { type: Date },
});

const studentSchema = createSchema(
  {
    admissionNo: { type: String, required: true, unique: true, trim: true, uppercase: true },
    grNo: { type: String, trim: true }, // general register no. (used on LC)
    firstName: { type: String, required: true, trim: true },
    middleName: { type: String, trim: true },
    lastName: { type: String, trim: true },
    dob: { type: Date, required: true },
    gender: { type: String, enum: GENDERS },
    photoFileId: { type: ObjectId, ref: 'UploadedFile' },
    admissionDate: { type: Date },
    current: { type: enrollmentSchema },
    history: { type: [historySchema], default: [] },
    guardians: { type: [guardianSchema], default: [] },
    address: { type: String },
    extra: {
      // fields frequently needed on LC
      nationality: String,
      religion: String,
      caste: String,
      motherTongue: String,
      placeOfBirth: String,
      aadhaarLast4: { type: String, match: /^\d{4}$/ }, // never store full Aadhaar
    },
    auth: { type: studentAuthSchema, default: () => ({}) },
    status: { type: String, enum: STUDENT_STATUS, default: 'active' },
    leftAt: { type: Date },
    communicationPrefs: {
      announcements: { type: Boolean, default: true }, // opt-out of non-essential mail (B4 #8)
    },
  },
  { collection: 'students', audit: true, softDelete: true },
);

studentSchema.index({ 'current.academicYearId': 1, 'current.classId': 1, 'current.division': 1 });
studentSchema.index({ 'guardians.email': 1 });
studentSchema.index({ 'guardians.phone': 1 });
studentSchema.index({ status: 1 });
studentSchema.index({ firstName: 1, lastName: 1 });

studentSchema.virtual('fullName').get(function fullName() {
  return [this.firstName, this.middleName, this.lastName].filter(Boolean).join(' ');
});

studentSchema.methods.isLocked = function isLocked() {
  return Boolean(this.auth?.lockedUntil && this.auth.lockedUntil > new Date());
};

/** All verified guardian emails (fallback: all guardian emails). */
studentSchema.methods.guardianEmails = function guardianEmails({ verifiedOnly = false } = {}) {
  return this.guardians
    .filter((g) => g.email && (!verifiedOnly || g.emailVerified))
    .map((g) => g.email);
};

const Student = createModel('Student', studentSchema);
export default Student;
