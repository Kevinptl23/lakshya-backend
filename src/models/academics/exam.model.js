import { createSchema, createModel, ObjectId } from '../helpers.js';
import { EXAM_STATUS } from '../constants.js';

const examSchema = createSchema(
  {
    academicYearId: { type: ObjectId, ref: 'AcademicYear', required: true },
    name: { type: String, required: true, trim: true }, // "Term 1", "Annual"
    classIds: [{ type: ObjectId, ref: 'SchoolClass' }],
    resultDate: { type: Date },
    status: { type: String, enum: EXAM_STATUS, default: 'draft' },
    publishedAt: { type: Date },
    publishedBy: { type: ObjectId, ref: 'StaffUser' },
  },
  { collection: 'exams', audit: true, softDelete: true },
);

examSchema.index({ academicYearId: 1, name: 1 }, { unique: true });
examSchema.index({ status: 1, resultDate: -1 });

const Exam = createModel('Exam', examSchema);
export default Exam;
