import { createSchema, createModel, ObjectId } from '../helpers.js';
import { REGISTRATION_STATUS } from '../constants.js';

const alumniEventRegistrationSchema = createSchema(
  {
    eventId: { type: ObjectId, ref: 'AlumniEvent', required: true },
    alumniId: { type: ObjectId, ref: 'Alumni', required: true },
    guests: { type: Number, default: 0, min: 0 },
    note: { type: String },
    status: { type: String, enum: REGISTRATION_STATUS, default: 'registered' },
  },
  { collection: 'alumni_event_registrations' },
);

alumniEventRegistrationSchema.index({ eventId: 1, alumniId: 1 }, { unique: true });
alumniEventRegistrationSchema.index({ alumniId: 1, createdAt: -1 });

const AlumniEventRegistration = createModel('AlumniEventRegistration', alumniEventRegistrationSchema);
export default AlumniEventRegistration;
