import { createSchema, createModel, ObjectId } from '../helpers.js';
import { PUBLISH_STATUS } from '../constants.js';

/** Alumni Spotlight / success stories. */
const alumniStorySchema = createSchema(
  {
    alumniId: { type: ObjectId, ref: 'Alumni' },
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true },
    body: { type: String }, // sanitized HTML
    image: { type: ObjectId, ref: 'UploadedFile' },
    featured: { type: Boolean, default: false },
    showOnPublicSite: { type: Boolean, default: true },
    status: { type: String, enum: PUBLISH_STATUS, default: 'draft' },
    publishedAt: { type: Date },
  },
  { collection: 'alumni_stories', audit: true, softDelete: true },
);

alumniStorySchema.index({ status: 1, featured: -1, publishedAt: -1 });

const AlumniStory = createModel('AlumniStory', alumniStorySchema);
export default AlumniStory;
