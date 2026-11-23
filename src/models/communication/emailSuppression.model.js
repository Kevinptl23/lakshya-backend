import { createSchema, createModel, EMAIL_REGEX } from '../helpers.js';
import { SUPPRESSION_REASONS, SUPPRESSION_SCOPE } from '../constants.js';

/** Addresses we must not email (bounces, complaints, unsubscribes). */
const emailSuppressionSchema = createSchema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      match: EMAIL_REGEX,
    },
    reason: { type: String, enum: SUPPRESSION_REASONS, required: true },
    scope: { type: String, enum: SUPPRESSION_SCOPE, default: 'all' }, // 'announcement' = still gets transactional
    detail: { type: String },
  },
  { collection: 'email_suppressions' },
);

const EmailSuppression = createModel('EmailSuppression', emailSuppressionSchema);
export default EmailSuppression;
