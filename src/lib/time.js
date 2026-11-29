/**
 * Date helpers for a school timezone (default Asia/Kolkata).
 * Dates are stored in UTC; opening hours like "09:00" are in the school's local time.
 */

/** Minutes the timezone is ahead of UTC at a given moment (Asia/Kolkata → 330). */
function offsetMinutes(timeZone, at) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return Math.round((asUtc - at.getTime()) / 60000);
}

/** "2026-12-01" + "09:30" in the school's timezone → Date (UTC). */
export function zonedToUtc(dateStr, hhmm, timeZone) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [h, min] = hhmm.split(':').map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d, h, min));
  return new Date(guess.getTime() - offsetMinutes(timeZone, guess) * 60000);
}

/** Date → "2026-12-01" in the school's timezone. */
export function localDateString(date, timeZone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/** Day of the week (0 = Sunday) of "2026-12-01". */
export const weekday = (dateStr) => new Date(`${dateStr}T12:00:00Z`).getUTCDay();

/** Start and end (UTC) of a local calendar day. */
export function localDayRange(dateStr, timeZone) {
  const start = zonedToUtc(dateStr, '00:00', timeZone);
  return { start, end: new Date(start.getTime() + 24 * 3600 * 1000) };
}

/** "1 Dec 2026, 9:30 am" in the school's timezone (for emails). */
export const formatDateTime = (date, timeZone) =>
  new Intl.DateTimeFormat('en-IN', { timeZone, dateStyle: 'medium', timeStyle: 'short' }).format(date);

export const formatDate = (date, timeZone = 'Asia/Kolkata') =>
  date ? new Intl.DateTimeFormat('en-IN', { timeZone, dateStyle: 'medium' }).format(date) : '';

/** YYYY-MM-DD (UTC) of a Date stored at UTC midnight, e.g. a date of birth. */
export const isoDay = (date) => (date ? new Date(date).toISOString().slice(0, 10) : null);
