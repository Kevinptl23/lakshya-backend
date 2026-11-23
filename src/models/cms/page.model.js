import { createSchema, createModel, subSchema, ObjectId, Mixed } from '../helpers.js';
import { PAGE_SECTIONS, PAGE_BLOCK_TYPES, PUBLISH_STATUS } from '../constants.js';

export const seoSchema = subSchema({
  metaTitle: { type: String, trim: true, maxlength: 70 },
  metaDescription: { type: String, trim: true, maxlength: 170 },
  ogImage: { type: ObjectId, ref: 'UploadedFile' },
  canonical: { type: String, trim: true },
  schemaJson: { type: Mixed }, // JSON-LD
  noIndex: { type: Boolean, default: false },
});

const blockSchema = subSchema({
  type: { type: String, enum: PAGE_BLOCK_TYPES, required: true },
  data: { type: Mixed, default: {} }, // shape depends on type; validated by zod in the service
});

const pageSchema = createSchema(
  {
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true },
    title: { type: String, required: true, trim: true },
    section: { type: String, enum: PAGE_SECTIONS, default: 'custom' },
    blocks: { type: [blockSchema], default: [] },
    seo: { type: seoSchema, default: () => ({}) },
    status: { type: String, enum: PUBLISH_STATUS, default: 'draft' },
    publishedAt: { type: Date },
    order: { type: Number, default: 0 },
  },
  { collection: 'pages', audit: true, softDelete: true },
);

pageSchema.index({ section: 1, status: 1, order: 1 });

const Page = createModel('Page', pageSchema);
export default Page;
