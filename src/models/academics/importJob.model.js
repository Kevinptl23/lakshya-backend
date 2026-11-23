import { createSchema, createModel, ObjectId, Mixed } from '../helpers.js';
import { IMPORT_TYPES, IMPORT_STATUS } from '../constants.js';

/** Tracks an Excel/CSV bulk import processed by the `import` queue. */
const importJobSchema = createSchema(
  {
    type: { type: String, enum: IMPORT_TYPES, required: true },
    fileKey: { type: String, required: true }, // private storage key of uploaded file
    originalName: { type: String },
    context: { type: Mixed }, // e.g. { examId } for result imports
    status: { type: String, enum: IMPORT_STATUS, default: 'queued' },
    stats: {
      total: { type: Number, default: 0 },
      processed: { type: Number, default: 0 },
      inserted: { type: Number, default: 0 },
      updated: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
    },
    errorReportKey: { type: String }, // xlsx with failed rows + reasons
    errorMessage: { type: String },
    startedAt: { type: Date },
    finishedAt: { type: Date },
  },
  { collection: 'import_jobs', audit: true },
);

importJobSchema.index({ type: 1, createdAt: -1 });
importJobSchema.index({ status: 1 });

const ImportJob = createModel('ImportJob', importJobSchema);
export default ImportJob;
