import { createSchema, createModel, ObjectId } from '../helpers.js';

/** Holiday / leave / blocked time. hostId = null → applies to all hosts (school holiday). */
const appointmentBlockedTimeSchema = createSchema(
  {
    hostId: { type: ObjectId, ref: 'AppointmentHost', default: null },
    startAt: { type: Date, required: true },
    endAt: {
      type: Date,
      required: true,
      validate: {
        validator(v) {
          return !this.startAt || v > this.startAt;
        },
        message: 'endAt must be after startAt',
      },
    },
    reason: { type: String, trim: true },
  },
  { collection: 'appointment_blocked_times', audit: true },
);

appointmentBlockedTimeSchema.index({ hostId: 1, startAt: 1, endAt: 1 });

const AppointmentBlockedTime = createModel('AppointmentBlockedTime', appointmentBlockedTimeSchema);
export default AppointmentBlockedTime;
