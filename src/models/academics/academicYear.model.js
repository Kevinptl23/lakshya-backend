import { createSchema, createModel } from '../helpers.js';

const academicYearSchema = createSchema(
  {
    label: { type: String, required: true, unique: true, trim: true, match: /^\d{4}-\d{2}$/ }, // "2026-27"
    startDate: { type: Date, required: true },
    endDate: {
      type: Date,
      required: true,
      validate: {
        validator(v) {
          return !this.startDate || v > this.startDate;
        },
        message: 'endDate must be after startDate',
      },
    },
    isCurrent: { type: Boolean, default: false },
  },
  { collection: 'academic_years', audit: true },
);

// Only one academic year can be current.
academicYearSchema.index(
  { isCurrent: 1 },
  { unique: true, partialFilterExpression: { isCurrent: true } },
);

const AcademicYear = createModel('AcademicYear', academicYearSchema);
export default AcademicYear;
