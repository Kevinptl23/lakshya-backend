import { createSchema, createModel, subSchema, ObjectId } from '../helpers.js';
import { RESULT_STATUS } from '../constants.js';

const subjectSchema = subSchema({
  name: { type: String, required: true, trim: true },
  code: { type: String, trim: true },
  maxMarks: { type: Number, min: 0 },
  marks: { type: Number, min: 0 }, // null when only grade is given
  grade: { type: String, trim: true },
  remark: { type: String, trim: true },
});

const generatedDocSchema = subSchema({
  fileKey: { type: String }, // private storage key of generated PDF
  refNo: { type: String }, // e.g. RES-2026-000123
  verifyToken: { type: String }, // random, used in QR
  generatedAt: { type: Date },
});

const resultSchema = createSchema(
  {
    studentId: { type: ObjectId, ref: 'Student', required: true },
    examId: { type: ObjectId, ref: 'Exam', required: true },
    // denormalized for fast filtering / bulk email
    academicYearId: { type: ObjectId, ref: 'AcademicYear', required: true },
    classId: { type: ObjectId, ref: 'SchoolClass', required: true },
    division: { type: String, trim: true, uppercase: true },
    subjects: { type: [subjectSchema], default: [] },
    totals: {
      total: Number,
      max: Number,
      percentage: Number,
      grade: String,
      rank: Number,
      result: String, // pass / fail / promoted ...
    },
    attendance: { present: Number, total: Number },
    teacherRemark: { type: String },
    status: { type: String, enum: RESULT_STATUS, default: 'draft' },
    publishedAt: { type: Date },
    document: { type: generatedDocSchema },
  },
  { collection: 'results', audit: true },
);

resultSchema.index({ studentId: 1, examId: 1 }, { unique: true });
resultSchema.index({ examId: 1, status: 1 });
resultSchema.index({ studentId: 1, academicYearId: -1, status: 1 });
resultSchema.index({ academicYearId: 1, classId: 1, division: 1 });
resultSchema.index({ 'document.verifyToken': 1 }, { unique: true, sparse: true });
resultSchema.index({ 'document.refNo': 1 }, { unique: true, sparse: true });

const Result = createModel('Result', resultSchema);
export default Result;
