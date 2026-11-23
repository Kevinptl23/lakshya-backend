import { createSchema, createModel, ObjectId } from '../helpers.js';
import { PUBLISH_STATUS } from '../constants.js';

const galleryAlbumSchema = createSchema(
  {
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true },
    description: { type: String },
    year: { type: Number, required: true },
    eventDate: { type: Date },
    coverFileId: { type: ObjectId, ref: 'UploadedFile' },
    mediaCount: { type: Number, default: 0 }, // maintained by media service
    forAlumni: { type: Boolean, default: false },
    status: { type: String, enum: PUBLISH_STATUS, default: 'draft' },
    order: { type: Number, default: 0 },
  },
  { collection: 'gallery_albums', audit: true, softDelete: true },
);

galleryAlbumSchema.index({ status: 1, year: -1, eventDate: -1 });

const GalleryAlbum = createModel('GalleryAlbum', galleryAlbumSchema);
export default GalleryAlbum;
