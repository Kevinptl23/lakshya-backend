import { createSchema, createModel, ObjectId } from '../helpers.js';
import { PLEDGE_TYPES, PLEDGE_STATUS } from '../constants.js';

/** Donation / mentorship interest form (B3 #8). No payment handled here. */
const alumniSupportInterestSchema = createSchema(
  {
    alumniId: { type: ObjectId, ref: 'Alumni', required: true },
    type: { type: String, enum: PLEDGE_TYPES, required: true },
    message: { type: String },
    amountRange: { type: String, trim: true }, // donation
    areas: { type: [String], default: [] }, // mentorship areas
    availability: { type: String, trim: true },
    status: { type: String, enum: PLEDGE_STATUS, default: 'new' },
    staffNote: { type: String },
  },
  { collection: 'alumni_support_interests', audit: true },
);

alumniSupportInterestSchema.index({ type: 1, status: 1, createdAt: -1 });
alumniSupportInterestSchema.index({ alumniId: 1 });

const AlumniSupportInterest = createModel('AlumniSupportInterest', alumniSupportInterestSchema);
export default AlumniSupportInterest;
