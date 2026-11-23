import { createSchema, createModel, ObjectId } from '../helpers.js';

/** Mandatory Public Disclosure entries (document or text value). */
const publicDisclosureSchema = createSchema(
  {
    section: { type: String, required: true, trim: true }, // e.g. "General Information", "Documents"
    title: { type: String, required: true, trim: true },
    value: { type: String, trim: true }, // plain value rows (e.g. affiliation no.)
    fileId: { type: ObjectId, ref: 'UploadedFile' }, // document rows
    order: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  { collection: 'public_disclosures', audit: true, softDelete: true },
);

publicDisclosureSchema.index({ section: 1, order: 1 });

const PublicDisclosure = createModel('PublicDisclosure', publicDisclosureSchema);
export default PublicDisclosure;
