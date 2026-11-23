import { createSchema, createModel, subSchema, ObjectId, Mixed } from '../helpers.js';
import { LC_SOURCE, LC_STATUS, PRINCIPAL_TYPES } from '../constants.js';

const historySchema = subSchema({
  status: { type: String, enum: LC_STATUS, required: true },
  at: { type: Date, default: Date.now },
  by: { type: ObjectId },
  byType: { type: String, enum: PRINCIPAL_TYPES },
  note: { type: String },
});

const lcSchema = createSchema(
  {
    studentId: { type: ObjectId, ref: 'Student', required: true },
    academicYearId: { type: ObjectId, ref: 'AcademicYear', required: true },
    serialNo: { type: String }, // assigned at issue time from counter `lc:<year>`
    refNo: { type: String },
    verifyToken: { type: String },
    // snapshot of LC fields at issue time (never changes after issue)
    data: {
      dateOfLeaving: Date,
      reason: String,
      conduct: String,
      lastClass: String,
      lastExam: String,
      progress: String,
      remarks: String,
      extra: { type: Mixed }, // board-specific fields
    },
    source: { type: String, enum: LC_SOURCE, default: 'generated' },
    status: { type: String, enum: LC_STATUS, default: 'requested' },
    request: {
      requestedAt: Date,
      reason: String,
      requestedBy: { type: ObjectId }, // student id or staff id
      requestedByType: { type: String, enum: PRINCIPAL_TYPES },
    },
    copyNo: { type: Number, default: 1 }, // 2+ = duplicate
    supersedes: { type: ObjectId, ref: 'LeavingCertificate' },
    fileKey: { type: String }, // private storage key (generated or uploaded PDF)
    approvedBy: { type: ObjectId, ref: 'StaffUser' },
    approvedAt: { type: Date },
    issuedAt: { type: Date },
    rejectionReason: { type: String },
    history: { type: [historySchema], default: [] },
  },
  { collection: 'leaving_certificates', audit: true },
);

lcSchema.index({ studentId: 1, createdAt: -1 });
lcSchema.index({ status: 1, createdAt: -1 });
lcSchema.index({ serialNo: 1 }, { unique: true, sparse: true });
lcSchema.index({ refNo: 1 }, { unique: true, sparse: true });
lcSchema.index({ verifyToken: 1 }, { unique: true, sparse: true });

const LeavingCertificate = createModel('LeavingCertificate', lcSchema);
export default LeavingCertificate;
