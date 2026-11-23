import { createSchema, createModel, ObjectId } from '../helpers.js';
import { FILE_VISIBILITY, PRINCIPAL_TYPES } from '../constants.js';

/** Metadata for every object in storage (S3 / R2 / local). */
const uploadedFileSchema = createSchema(
  {
    key: { type: String, required: true, unique: true }, // storage key, e.g. public/gallery/<uuid>.webp
    visibility: { type: String, enum: FILE_VISIBILITY, required: true },
    mime: { type: String, required: true },
    size: { type: Number, required: true }, // bytes
    originalName: { type: String, trim: true },
    width: { type: Number },
    height: { type: Number },
    variants: {
      thumb: { type: String }, // storage keys
      medium: { type: String },
    },
    ownerType: { type: String }, // model name that uses it, e.g. Post, Student
    ownerId: { type: ObjectId },
    uploadedBy: { type: ObjectId },
    uploadedByType: { type: String, enum: [...PRINCIPAL_TYPES, 'visitor', 'system'] },
  },
  { collection: 'uploaded_files', softDelete: true },
);

uploadedFileSchema.index({ ownerType: 1, ownerId: 1 });
uploadedFileSchema.index({ createdAt: -1 });

const UploadedFile = createModel('UploadedFile', uploadedFileSchema);
export default UploadedFile;
