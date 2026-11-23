import { createSchema, createModel } from '../helpers.js';

/** A class / grade (e.g. "Grade 5") with its divisions. Named SchoolClass to avoid the JS keyword. */
const schoolClassSchema = createSchema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    order: { type: Number, required: true }, // used for promotion: next class = order + 1
    divisions: { type: [String], default: ['A'] },
    active: { type: Boolean, default: true },
  },
  { collection: 'classes', audit: true },
);

schoolClassSchema.index({ order: 1 });

const SchoolClass = createModel('SchoolClass', schoolClassSchema);
export default SchoolClass;
