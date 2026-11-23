import { createSchema, createModel, ObjectId } from '../helpers.js';
import { MEDIA_TYPES } from '../constants.js';

const galleryItemSchema = createSchema(
  {
    albumId: { type: ObjectId, ref: 'GalleryAlbum' }, // null = standalone video in video gallery
    type: { type: String, enum: MEDIA_TYPES, required: true },
    fileId: {
      type: ObjectId,
      ref: 'UploadedFile',
      required() {
        return this.type === 'image';
      },
    },
    youtubeId: {
      type: String,
      trim: true,
      required() {
        return this.type === 'video';
      },
    },
    title: { type: String, trim: true },
    caption: { type: String, trim: true },
    order: { type: Number, default: 0 },
  },
  { collection: 'gallery_items', audit: true, softDelete: true },
);

galleryItemSchema.index({ albumId: 1, order: 1 });
galleryItemSchema.index({ type: 1, createdAt: -1 });

const GalleryItem = createModel('GalleryItem', galleryItemSchema);
export default GalleryItem;
