import { createSchema, createModel, ObjectId, Mixed } from '../helpers.js';
import { EMAIL_CATEGORIES, EMAIL_STATUS, EMAIL_RECIPIENT_TYPES } from '../constants.js';

/** One row per email per recipient (delivery log, B4 #7). */
const emailLogSchema = createSchema(
  {
    to: { type: String, required: true, lowercase: true, trim: true },
    toType: { type: String, enum: EMAIL_RECIPIENT_TYPES, default: 'other' },
    toId: { type: ObjectId }, // student / alumni / staff id
    templateKey: { type: String },
    subject: { type: String },
    category: { type: String, enum: EMAIL_CATEGORIES, default: 'transactional' },
    campaignId: { type: ObjectId, ref: 'EmailCampaign' },
    status: { type: String, enum: EMAIL_STATUS, default: 'queued' },
    provider: { type: String },
    providerMessageId: { type: String },
    error: { type: String },
    attempts: { type: Number, default: 0 },
    sentAt: { type: Date },
    deliveredAt: { type: Date },
    idempotencyKey: { type: String }, // same key = never sent twice
    resendOf: { type: ObjectId, ref: 'EmailLog' },
    meta: { type: Mixed }, // e.g. { appointmentId } / { resultId }
  },
  { collection: 'email_logs' },
);

emailLogSchema.index({ status: 1, createdAt: -1 });
emailLogSchema.index({ toId: 1, createdAt: -1 });
emailLogSchema.index({ to: 1, createdAt: -1 });
emailLogSchema.index({ campaignId: 1, status: 1 });
emailLogSchema.index({ providerMessageId: 1 }, { sparse: true });
emailLogSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });
// Optional retention: uncomment to auto-delete after 2 years.
// emailLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 2 * 365 * 24 * 60 * 60 });

const EmailLog = createModel('EmailLog', emailLogSchema);
export default EmailLog;
