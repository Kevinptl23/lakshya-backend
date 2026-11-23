import { createSchema, createModel, subSchema, ObjectId, EMAIL_REGEX } from '../helpers.js';
import { INQUIRY_TYPES, INQUIRY_STATUS } from '../constants.js';

const noteSchema = subSchema({
  text: { type: String, required: true },
  by: { type: ObjectId, ref: 'StaffUser' },
  at: { type: Date, default: Date.now },
});

/** Admission / contact / brochure-download inquiries from the public site. */
const inquirySchema = createSchema(
  {
    type: { type: String, enum: INQUIRY_TYPES, required: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true, match: EMAIL_REGEX },
    phone: { type: String, trim: true },
    grade: { type: String, trim: true }, // admission: grade sought
    studentName: { type: String, trim: true },
    subject: { type: String, trim: true },
    message: { type: String },
    source: { type: String, trim: true }, // page / utm source
    status: { type: String, enum: INQUIRY_STATUS, default: 'new' },
    assignedTo: { type: ObjectId, ref: 'StaffUser' },
    notes: { type: [noteSchema], default: [] },
    ip: { type: String },
  },
  { collection: 'inquiries', audit: true, softDelete: true },
);

inquirySchema.index({ type: 1, status: 1, createdAt: -1 });
inquirySchema.index({ email: 1 });
inquirySchema.index({ phone: 1 });

const Inquiry = createModel('Inquiry', inquirySchema);
export default Inquiry;
