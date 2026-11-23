import { createSchema, createModel, ObjectId } from '../helpers.js';
import { PEOPLE_TYPES } from '../constants.js';

/** Our People: faculty, advisory board, management, founder. */
const teamMemberSchema = createSchema(
  {
    type: { type: String, enum: PEOPLE_TYPES, required: true },
    name: { type: String, required: true, trim: true },
    designation: { type: String, trim: true },
    department: { type: String, trim: true },
    qualification: { type: String, trim: true },
    experience: { type: String, trim: true },
    photoFileId: { type: ObjectId, ref: 'UploadedFile' },
    bio: { type: String },
    message: { type: String }, // e.g. principal's / founder's welcome address
    order: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  { collection: 'team_members', audit: true, softDelete: true },
);

teamMemberSchema.index({ type: 1, active: 1, order: 1 });

const TeamMember = createModel('TeamMember', teamMemberSchema);
export default TeamMember;
