import { createSchema, createModel } from '../helpers.js';
import { JOB_STATUS } from '../constants.js';

const jobSchema = createSchema(
  {
    title: { type: String, required: true, trim: true },
    department: { type: String, trim: true },
    employmentType: { type: String, trim: true }, // full-time / part-time / contract
    description: { type: String }, // sanitized HTML
    qualifications: { type: String },
    experience: { type: String, trim: true },
    openings: { type: Number, min: 1, default: 1 },
    lastDate: { type: Date },
    status: { type: String, enum: JOB_STATUS, default: 'draft' },
  },
  { collection: 'jobs', audit: true, softDelete: true },
);

jobSchema.index({ status: 1, createdAt: -1 });

const Job = createModel('Job', jobSchema);
export default Job;
