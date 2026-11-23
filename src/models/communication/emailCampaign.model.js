import { createSchema, createModel, ObjectId } from '../helpers.js';
import { CAMPAIGN_STATUS, CAMPAIGN_AUDIENCE, EMAIL_CATEGORIES } from '../constants.js';

/** Bulk / targeted email (B4 #5, B3 #7). Expanded into EmailLog rows by the campaign queue. */
const emailCampaignSchema = createSchema(
  {
    title: { type: String, required: true, trim: true },
    templateKey: { type: String }, // either a template ...
    subject: { type: String }, // ... or a custom subject + html
    html: { type: String },
    category: { type: String, enum: EMAIL_CATEGORIES, default: 'announcement' },
    audience: {
      type: { type: String, enum: CAMPAIGN_AUDIENCE, required: true },
      academicYearId: { type: ObjectId, ref: 'AcademicYear' },
      classIds: [{ type: ObjectId, ref: 'SchoolClass' }],
      divisions: { type: [String], default: [] },
      studentIds: [{ type: ObjectId, ref: 'Student' }],
      batchYears: { type: [Number], default: [] },
      includeGuardians: { type: Boolean, default: true },
      includeStudents: { type: Boolean, default: false },
    },
    attachments: [{ type: ObjectId, ref: 'UploadedFile' }],
    status: { type: String, enum: CAMPAIGN_STATUS, default: 'draft' },
    scheduledAt: { type: Date },
    startedAt: { type: Date },
    completedAt: { type: Date },
    stats: {
      total: { type: Number, default: 0 },
      sent: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
      bounced: { type: Number, default: 0 },
      skipped: { type: Number, default: 0 }, // opted-out / suppressed
    },
  },
  { collection: 'email_campaigns', audit: true, softDelete: true },
);

emailCampaignSchema.index({ status: 1, scheduledAt: 1 });
emailCampaignSchema.index({ createdAt: -1 });

const EmailCampaign = createModel('EmailCampaign', emailCampaignSchema);
export default EmailCampaign;
