import { createSchema, createModel, subSchema, ObjectId, TIME_HHMM_REGEX } from '../helpers.js';
import { HOST_TYPES, BOOKER_TYPES, MEETING_MODES } from '../constants.js';

const weeklyHoursSchema = subSchema({
  day: { type: Number, min: 0, max: 6, required: true }, // 0 = Sunday
  start: { type: String, match: TIME_HHMM_REGEX, required: true }, // "09:00" (school timezone)
  end: {
    type: String,
    match: TIME_HHMM_REGEX,
    required: true,
    validate: {
      validator(v) {
        return !this.start || v > this.start; // HH:mm strings compare correctly
      },
      message: 'end must be after start',
    },
  },
});

/** A person or department that takes appointments, with its booking rules (B5 #3). */
const appointmentHostSchema = createSchema(
  {
    type: { type: String, enum: HOST_TYPES, required: true },
    name: { type: String, required: true, trim: true }, // "Principal", "Admissions Office"
    description: { type: String },
    staffUserIds: [{ type: ObjectId, ref: 'StaffUser' }], // who manages / gets notified
    email: { type: String, trim: true, lowercase: true },
    weeklyHours: { type: [weeklyHoursSchema], default: [] },
    slotMinutes: { type: Number, default: 15, min: 5, max: 240 },
    bufferMinutes: { type: Number, default: 0, min: 0, max: 120 },
    dailyLimit: { type: Number, min: 1 }, // null = no limit
    minNoticeHours: { type: Number, default: 12, min: 0 },
    maxDaysAhead: { type: Number, default: 30, min: 1 },
    allowedBookers: {
      type: [{ type: String, enum: BOOKER_TYPES.filter((t) => t !== 'admin') }],
      default: ['student'],
    },
    purposes: { type: [String], default: [] },
    meetingMode: { type: String, enum: MEETING_MODES, default: 'in_person' },
    location: { type: String, trim: true },
    requiresApproval: { type: Boolean, default: true },
    active: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
  },
  { collection: 'appointment_hosts', audit: true, softDelete: true },
);

appointmentHostSchema.index({ active: 1, order: 1 });

const AppointmentHost = createModel('AppointmentHost', appointmentHostSchema);
export default AppointmentHost;
