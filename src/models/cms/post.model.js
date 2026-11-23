import { createSchema, createModel, ObjectId } from '../helpers.js';
import { POST_TYPES, PUBLISH_STATUS } from '../constants.js';
import { seoSchema } from './page.model.js';

/** Feed-type content: news, achievements, circulars, highlights, focus-on, menus, schedules. */
const postSchema = createSchema(
  {
    type: { type: String, enum: POST_TYPES, required: true },
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true, lowercase: true },
    excerpt: { type: String, trim: true, maxlength: 500 },
    body: { type: String }, // sanitized HTML
    coverImage: { type: ObjectId, ref: 'UploadedFile' },
    category: { type: String, trim: true },
    year: { type: Number }, // achievements filter (Part A #14)
    tags: { type: [String], default: [] },
    attachments: [{ type: ObjectId, ref: 'UploadedFile' }], // downloadable circulars / menus
    link: { type: String, trim: true }, // for highlight / focus-on tiles
    seo: { type: seoSchema, default: () => ({}) },
    status: { type: String, enum: PUBLISH_STATUS, default: 'draft' },
    publishedAt: { type: Date },
    pinned: { type: Boolean, default: false },
  },
  { collection: 'posts', audit: true, softDelete: true },
);

postSchema.index({ type: 1, slug: 1 }, { unique: true });
postSchema.index({ type: 1, status: 1, pinned: -1, publishedAt: -1 });
postSchema.index({ type: 1, year: 1, category: 1 });
postSchema.index({ title: 'text', excerpt: 'text' });

const Post = createModel('Post', postSchema);
export default Post;
