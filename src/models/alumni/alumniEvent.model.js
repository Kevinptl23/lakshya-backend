import { createSchema, createModel, ObjectId } from '../helpers.js';
import { PUBLISH_STATUS } from '../constants.js';

const alumniEventSchema = createSchema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String },
    startAt: { type: Date, required: true },
    endAt: { type: Date },
    venue: { type: String, trim: true },
    onlineLink: { type: String, trim: true },
    coverImage: { type: ObjectId, ref: 'UploadedFile' },
    capacity: { type: Number, min: 0 }, // null = unlimited
    registeredCount: { type: Number, default: 0 }, // maintained atomically by service
    registrationOpen: { type: Boolean, default: true },
    batchYears: { type: [Number], default: [] }, // empty = all batches
    status: { type: String, enum: PUBLISH_STATUS, default: 'draft' },
  },
  { collection: 'alumni_events', audit: true, softDelete: true },
);

alumniEventSchema.index({ status: 1, startAt: -1 });

const AlumniEvent = createModel('AlumniEvent', alumniEventSchema);
export default AlumniEvent;
