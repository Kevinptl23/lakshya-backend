import { createSchema, createModel, ObjectId } from '../helpers.js';
import { PRINCIPAL_TYPES, DOCUMENT_TYPES } from '../constants.js';

const THREE_YEARS_SECONDS = 3 * 365 * 24 * 60 * 60;

/** Every result / LC download (B2 #9). */
const downloadLogSchema = createSchema(
  {
    principalId: { type: ObjectId, required: true },
    principalType: { type: String, enum: PRINCIPAL_TYPES, required: true },
    documentType: { type: String, enum: DOCUMENT_TYPES, required: true },
    documentId: { type: ObjectId, required: true },
    ip: { type: String },
    userAgent: { type: String },
  },
  { collection: 'download_logs', timestamps: { createdAt: true, updatedAt: false } },
);

downloadLogSchema.index({ principalId: 1, createdAt: -1 });
downloadLogSchema.index({ documentType: 1, documentId: 1, createdAt: -1 });
downloadLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: THREE_YEARS_SECONDS });

const DownloadLog = createModel('DownloadLog', downloadLogSchema);
export default DownloadLog;
