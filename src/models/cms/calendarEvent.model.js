import { createSchema, createModel, ObjectId } from '../helpers.js';
import { EVENT_CATEGORIES, EVENT_AUDIENCE, PUBLISH_STATUS } from '../constants.js';

/** Academic calendar entry. */
const calendarEventSchema = createSchema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String },
    startAt: { type: Date, required: true },
    endAt: {
      type: Date,
      required: true,
      validate: {
        validator(v) {
          return !this.startAt || v >= this.startAt;
        },
        message: 'endAt must be on or after startAt',
      },
    },
    allDay: { type: Boolean, default: true },
    category: { type: String, enum: EVENT_CATEGORIES, default: 'event' },
    location: { type: String, trim: true },
    coverImage: { type: ObjectId, ref: 'UploadedFile' },
    isHighlight: { type: Boolean, default: false },
    audience: { type: String, enum: EVENT_AUDIENCE, default: 'public' },
    status: { type: String, enum: PUBLISH_STATUS, default: 'published' },
  },
  { collection: 'calendar_events', audit: true, softDelete: true },
);

calendarEventSchema.index({ startAt: 1, endAt: 1 });
calendarEventSchema.index({ audience: 1, status: 1, startAt: 1 });

const CalendarEvent = createModel('CalendarEvent', calendarEventSchema);
export default CalendarEvent;
