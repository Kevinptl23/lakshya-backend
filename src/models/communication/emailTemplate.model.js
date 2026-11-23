import { createSchema, createModel } from '../helpers.js';
import { EMAIL_CATEGORIES } from '../constants.js';

/** Editable branded email template. Placeholders use Handlebars: {{student.name}} */
const emailTemplateSchema = createSchema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      match: /^[a-z0-9_]+$/,
    }, // e.g. result_published
    name: { type: String, required: true, trim: true },
    description: { type: String },
    subject: { type: String, required: true },
    html: { type: String, required: true },
    text: { type: String }, // plain-text fallback (auto-generated if empty)
    variables: { type: [String], default: [] }, // documented placeholders for the editor
    category: { type: String, enum: EMAIL_CATEGORIES, default: 'transactional' },
    isSystem: { type: Boolean, default: false }, // system templates cannot be deleted
    active: { type: Boolean, default: true },
  },
  { collection: 'email_templates', audit: true },
);

const EmailTemplate = createModel('EmailTemplate', emailTemplateSchema);
export default EmailTemplate;
