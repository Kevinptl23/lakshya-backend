import { createSchema, createModel, subSchema, ObjectId, EMAIL_REGEX } from '../helpers.js';
import {
  APPOINTMENT_STATUS,
  APPOINTMENT_ACTIVE_STATUS,
  BOOKER_TYPES,
  MEETING_MODES,
  PRINCIPAL_TYPES,
} from '../constants.js';

const historySchema = subSchema({
  from: { type: String, enum: APPOINTMENT_STATUS },
  to: { type: String, enum: APPOINTMENT_STATUS, required: true },
  at: { type: Date, default: Date.now },
  by: { type: ObjectId },
  byType: { type: String, enum: [...PRINCIPAL_TYPES, 'visitor', 'system'] },
  note: { type: String },
  previousStartAt: { type: Date }, // set on reschedule
});

const isActive = (status) => APPOINTMENT_ACTIVE_STATUS.includes(status);

const appointmentSchema = createSchema(
  {
    hostId: { type: ObjectId, ref: 'AppointmentHost', required: true },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    bookedBy: {
      type: { type: String, enum: BOOKER_TYPES, required: true },
      studentId: { type: ObjectId, ref: 'Student' },
      staffUserId: { type: ObjectId, ref: 'StaffUser' }, // admin who created it (phone / email request)
      name: { type: String, required: true, trim: true },
      email: { type: String, trim: true, lowercase: true, match: EMAIL_REGEX },
      phone: { type: String, trim: true },
    },
    purpose: { type: String, required: true, trim: true },
    message: { type: String },
    mode: { type: String, enum: MEETING_MODES.filter((m) => m !== 'both'), default: 'in_person' },
    meetingLink: { type: String, trim: true },
    status: { type: String, enum: APPOINTMENT_STATUS, default: 'requested' },
    /**
     * true while the appointment occupies its slot. Kept in sync with `status` by hooks below.
     * Used by the unique partial index → DB guarantees no double booking.
     */
    holdsSlot: { type: Boolean, default: true },
    proposedSlot: { startAt: Date, endAt: Date },
    history: { type: [historySchema], default: [] },
    reminderJobIds: { type: [String], default: [] },
    internalNotes: { type: String },
    cancelReason: { type: String },
  },
  { collection: 'appointments', audit: true },
);

// ── No double booking ────────────────────────────────────────────────────────
appointmentSchema.index(
  { hostId: 1, startAt: 1 },
  { unique: true, partialFilterExpression: { holdsSlot: true }, name: 'uniq_active_slot' },
);

appointmentSchema.index({ 'bookedBy.studentId': 1, startAt: -1 });
appointmentSchema.index({ status: 1, startAt: 1 });
appointmentSchema.index({ hostId: 1, startAt: 1, status: 1 });
appointmentSchema.index({ startAt: 1 });
appointmentSchema.index({ 'bookedBy.email': 1, status: 1 });

// ── Keep holdsSlot in sync with status ──────────────────────────────────────
appointmentSchema.pre('validate', function syncHoldsSlot() {
  this.holdsSlot = isActive(this.status);
});

appointmentSchema.pre(['findOneAndUpdate', 'updateOne', 'updateMany'], function syncOnUpdate() {
  const update = this.getUpdate() ?? {};
  const status = update.$set?.status ?? update.status;
  if (status === undefined) return;
  this.set('holdsSlot', isActive(status));
});

appointmentSchema.virtual('isActive').get(function isActiveVirtual() {
  return isActive(this.status);
});

const Appointment = createModel('Appointment', appointmentSchema);
export default Appointment;
