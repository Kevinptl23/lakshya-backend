import { Appointment, AppointmentBlockedTime } from '../../models/index.js';
import { zonedToUtc, localDateString, weekday, localDayRange } from '../../lib/time.js';

/**
 * Free appointment times of a host on one day (in the school's timezone).
 * Nothing is stored: slots = opening hours − blocked times − existing bookings,
 * on a fixed grid (slot length + buffer), so the same time is always the same slot.
 *
 * Rules: min notice (e.g. 12 h), how far ahead (e.g. 30 days), daily limit.
 * Staff booking for someone (phone request) may skip the notice and window rules.
 */
const MINUTE = 60_000;
const toMinutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const hhmmOf = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const overlaps = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && bStart < aEnd;

/** Every grid slot of the day (ignoring bookings and rules). */
function gridSlots(host, dateStr, timezone) {
  const step = host.slotMinutes + (host.bufferMinutes ?? 0);
  const slots = [];
  for (const window of host.weeklyHours.filter((w) => w.day === weekday(dateStr))) {
    for (let m = toMinutes(window.start); m + host.slotMinutes <= toMinutes(window.end); m += step) {
      const startAt = zonedToUtc(dateStr, hhmmOf(m), timezone);
      slots.push({ startAt, endAt: new Date(startAt.getTime() + host.slotMinutes * MINUTE) });
    }
  }
  return slots;
}

export async function daySlots(host, dateStr, { timezone, now = new Date(), staffBooking = false, excludeAppointmentId } = {}) {
  const today = localDateString(now, timezone);
  const lastDay = localDateString(new Date(now.getTime() + host.maxDaysAhead * 86400000), timezone);
  if (!staffBooking && (dateStr < today || dateStr > lastDay)) return { slots: [], reason: 'OUTSIDE_BOOKING_WINDOW' };

  const slots = gridSlots(host, dateStr, timezone);
  if (!slots.length) return { slots: [], reason: 'CLOSED' };

  const { start, end } = localDayRange(dateStr, timezone);
  const [blocks, booked] = await Promise.all([
    AppointmentBlockedTime.find({ hostId: { $in: [host._id, null] }, startAt: { $lt: end }, endAt: { $gt: start } }).lean(),
    Appointment.find({ hostId: host._id, holdsSlot: true, startAt: { $gte: start, $lt: end }, ...(excludeAppointmentId ? { _id: { $ne: excludeAppointmentId } } : {}) })
      .select('startAt endAt')
      .lean(),
  ]);

  const limitReached = Boolean(host.dailyLimit && booked.length >= host.dailyLimit);
  const earliest = new Date(now.getTime() + (staffBooking ? 0 : host.minNoticeHours) * 3600_000);
  const buffer = (host.bufferMinutes ?? 0) * MINUTE;

  return {
    reason: limitReached ? 'DAILY_LIMIT_REACHED' : undefined,
    slots: slots.map((s) => {
      let why = null;
      if (s.startAt < earliest) why = 'TOO_SOON';
      else if (blocks.some((b) => overlaps(s.startAt, s.endAt, b.startAt, b.endAt))) why = 'BLOCKED';
      else if (booked.some((b) => overlaps(s.startAt, new Date(s.endAt.getTime() + buffer), b.startAt, new Date(b.endAt.getTime() + buffer)))) why = 'BOOKED';
      else if (limitReached) why = 'DAILY_LIMIT_REACHED';
      return { startAt: s.startAt, endAt: s.endAt, available: !why, ...(why ? { reason: why } : {}) };
    }),
  };
}

/** The slot that starts at `startAt`, or null when that time is not on the host's grid. */
export async function findSlot(host, startAt, options) {
  const dateStr = localDateString(startAt, options.timezone);
  const { slots } = await daySlots(host, dateStr, options);
  return slots.find((s) => s.startAt.getTime() === startAt.getTime()) ?? null;
}
