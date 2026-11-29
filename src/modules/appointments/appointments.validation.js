import { z } from 'zod';
import { HOST_TYPES, MEETING_MODES, APPOINTMENT_STATUS } from '../../models/constants.js';
import { objectId, objectIdList, email, phone, personName, dateTime, shortText, longText, httpUrl, order, nonEmpty, paginationQuery } from '../../core/validators.js';

const optionalText = (max) => shortText(max).optional();
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm, e.g. 09:30');

// ── Hosts (who takes appointments, and when) ──
const weeklyHours = z
  .array(z.object({ day: z.number().int().min(0).max(6), start: hhmm, end: hhmm }).strict().refine((w) => w.end > w.start, 'End must be after start'))
  .max(28)
  .superRefine((list, ctx) => {
    // No overlapping windows on the same day
    for (let d = 0; d < 7; d++) {
      const day = list.filter((w) => w.day === d).sort((a, b) => a.start.localeCompare(b.start));
      for (let i = 1; i < day.length; i++) {
        if (day[i].start < day[i - 1].end) ctx.addIssue({ code: 'custom', message: `Opening hours overlap on day ${d}` });
      }
    }
  });

const hostFields = {
  type: z.enum(HOST_TYPES),
  name: shortText(100).min(2, 'Name is required'),
  description: longText(2000).optional(),
  staffUserIds: objectIdList(20).optional(),
  email: email.optional(),
  weeklyHours,
  slotMinutes: z.number().int().min(5).max(240).optional(),
  bufferMinutes: z.number().int().min(0).max(120).optional(),
  dailyLimit: z.number().int().min(1).max(200).nullable().optional(),
  minNoticeHours: z.number().int().min(0).max(24 * 30).optional(),
  maxDaysAhead: z.number().int().min(1).max(365).optional(),
  allowedBookers: z.array(z.enum(['student', 'visitor'])).max(2).optional(),
  purposes: z.array(shortText(100).min(1)).max(30).optional(),
  meetingMode: z.enum(MEETING_MODES).optional(),
  location: optionalText(200),
  requiresApproval: z.boolean().optional(),
  active: z.boolean().optional(),
  order: order.optional(),
};
export const createHostSchema = z.object(hostFields).strict();
export const updateHostSchema = nonEmpty(z.object(hostFields).partial().strict());

// ── Blocked time (holidays, leave) ──
const blockFields = { hostId: objectId.nullable().optional(), startAt: dateTime, endAt: dateTime, reason: optionalText(200) };
const ordered = (b) => !b.startAt || !b.endAt || b.endAt > b.startAt;
export const createBlockSchema = z.object(blockFields).strict().refine(ordered, { message: 'End must be after start', path: ['endAt'] });
export const updateBlockSchema = nonEmpty(z.object(blockFields).partial().strict()).refine(ordered, { message: 'End must be after start', path: ['endAt'] });
export const listBlocksQuery = paginationQuery.extend({ hostId: objectId.optional(), from: dateTime.optional() }).strict();

// ── Slots ──
export const slotsQuery = z.object({ date: z.iso.date('Use the format YYYY-MM-DD') }).strict();

// ── Booking ──
const bookingBase = {
  hostId: objectId,
  startAt: dateTime,
  purpose: shortText(150).min(2, 'Tell us the purpose'),
  message: longText(2000).optional(),
  mode: z.enum(['in_person', 'online']).optional(),
};
export const studentBookingSchema = z.object(bookingBase).strict();
export const visitorBookingSchema = z.object({ ...bookingBase, name: personName, phone: phone.optional() }).strict();
export const adminBookingSchema = z
  .object({
    ...bookingBase,
    studentId: objectId.optional(),
    name: personName.optional(),
    email: email.optional(),
    phone: phone.optional(),
    meetingLink: httpUrl.optional(),
  })
  .strict()
  .refine((b) => b.studentId || b.name, { message: 'Choose a student or enter a name', path: ['name'] });

// ── Changes ──
export const newTimeSchema = z.object({ startAt: dateTime, note: optionalText(500) }).strict();
export const noteSchema = z.object({ note: optionalText(500) }).strict();
export const reasonSchema = z.object({ reason: shortText(500).min(3, 'Give a reason') }).strict();
export const updateAppointmentSchema = nonEmpty(
  z.object({ internalNotes: longText(5000).optional(), meetingLink: httpUrl.nullable().optional() }).strict(),
);

export const listAppointmentsQuery = paginationQuery
  .extend({
    status: z.enum(APPOINTMENT_STATUS).optional(),
    hostId: objectId.optional(),
    from: dateTime.optional(),
    to: dateTime.optional(),
    q: optionalText(100),
  })
  .strict();
export const calendarQuery = z
  .object({ from: dateTime, to: dateTime, hostId: objectId.optional() })
  .strict()
  .refine((q) => q.to > q.from && q.to - q.from <= 62 * 86400000, 'Choose a range of up to two months');
export const exportQuery = z.object({ from: dateTime, to: dateTime, hostId: objectId.optional(), status: z.enum(APPOINTMENT_STATUS).optional() }).strict();
