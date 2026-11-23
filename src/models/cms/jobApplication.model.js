import { createSchema, createModel, ObjectId, EMAIL_REGEX } from '../helpers.js';
import { APPLICATION_STATUS } from '../constants.js';

const jobApplicationSchema = createSchema(
  {
    jobId: { type: ObjectId, ref: 'Job', required: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true, match: EMAIL_REGEX },
    phone: { type: String, required: true, trim: true },
    experience: { type: String, trim: true },
    currentOrganization: { type: String, trim: true },
    coverLetter: { type: String },
    resumeFileId: { type: ObjectId, ref: 'UploadedFile', required: true }, // private bucket
    status: { type: String, enum: APPLICATION_STATUS, default: 'new' },
    notes: { type: String },
    ip: { type: String },
  },
  { collection: 'job_applications', audit: true, softDelete: true },
);

jobApplicationSchema.index({ jobId: 1, status: 1, createdAt: -1 });
jobApplicationSchema.index({ email: 1 });

const JobApplication = createModel('JobApplication', jobApplicationSchema);
export default JobApplication;
