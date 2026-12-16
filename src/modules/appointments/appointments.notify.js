import env from '../../config/env.js';
import { Appointment, AppointmentHost, StaffUser } from '../../models/index.js';
import { enqueue, cancelJob } from '../../lib/queue.js';
import { buildIcs } from '../../lib/ics.js';
import { formatDateTime } from '../../lib/time.js';
import { sendEmail, sendEmailToMany } from '../communication/email.service.js';
import { getSettings, timezone } from '../settings/settings.service.js';

/** Emails, calendar invites and reminders for appointments. */
export const STATUS_LABELS = {
  requested: 'Request received (waiting for approval)',
  proposed: 'New time suggested',
  approved: 'Confirmed',
  rescheduled: 'Moved to a new time',
  cancelled: 'Cancelled',
  rejected: 'Not accepted',
  completed: 'Completed',
  no_show: 'Marked as missed',
};
const CONFIRMED = ['approved', 'rescheduled'];

export function icsFor(appt, host, { cancelled = false } = {}) {
  return buildIcs({
    uid: `appointment-${appt._id}@lakshya`,
    sequence: appt.history?.length ?? 0,
    start: appt.startAt,
    end: appt.endAt,
    title: `Appointment with ${host.name}`,
    description: appt.purpose,
    location: appt.mode === 'online' ? appt.meetingLink : host.location,
    method: cancelled ? 'CANCEL' : 'REQUEST',
  });
}

/** Tell the person who booked about the new status (with a calendar invite when confirmed or cancelled). */
export async function notifyBooker(appt, { note } = {}) {
  if (!appt.bookedBy?.email) return;
  const [host, tz] = await Promise.all([AppointmentHost.findById(appt.hostId).setOptions({ withDeleted: true }).lean(), timezone()]);
  const withInvite = CONFIRMED.includes(appt.status) || appt.status === 'cancelled';
  await sendEmail({
    to: appt.bookedBy.email,
    templateKey: 'appointment_update',
    toType: appt.bookedBy.type === 'student' ? 'guardian' : 'visitor',
    toId: appt.bookedBy.studentId,
    data: {
      name: appt.bookedBy.name,
      hostName: host.name,
      when: formatDateTime(appt.startAt, tz),
      statusLabel: STATUS_LABELS[appt.status],
      note,
      location: appt.mode === 'online' ? undefined : host.location,
      meetingLink: appt.mode === 'online' ? appt.meetingLink : undefined,
      proposedWhen: appt.status === 'proposed' && appt.proposedSlot?.startAt ? formatDateTime(appt.proposedSlot.startAt, tz) : undefined,
    },
    attachments: withInvite ? [{ filename: 'appointment.ics', content: icsFor(appt, host, { cancelled: appt.status === 'cancelled' }), contentType: 'text/calendar; charset=utf-8' }] : [],
    idempotencyKey: `appointment:${appt._id}:${appt.history?.length ?? 0}`,
    meta: { appointmentId: appt._id },
  });
}

/** New request → the host's staff and the host mailbox. */
export async function notifyStaff(appt) {
  const host = await AppointmentHost.findById(appt.hostId).lean();
  const staff = await StaffUser.find({ _id: { $in: host.staffUserIds ?? [] }, status: 'active' }).select('email').lean();
  await sendEmailToMany([host.email, ...staff.map((s) => s.email)], {
    templateKey: 'appointment_staff_alert',
    toType: 'staff',
    data: {
      hostName: host.name,
      bookerName: appt.bookedBy.name,
      when: formatDateTime(appt.startAt, await timezone()),
      purpose: appt.purpose,
      adminUrl: `${env.PORTAL_URL}/admin/appointments/${appt._id}`,
    },
    idempotencyKey: `appointment-staff:${appt._id}:${appt.startAt.valueOf()}`,
  });
}

/**
 * (Re)plan reminders, e.g. 24 h and 1 h before. Old reminders are cancelled; a reminder
 * also checks the appointment again when it fires, so a stale one never sends anything.
 */
export async function planReminders(appt) {
  for (const jobId of appt.reminderJobIds ?? []) await cancelJob('appointment.reminder', jobId);
  const ids = [];
  if (CONFIRMED.includes(appt.status) && appt.bookedBy?.email) {
    const offsets = (await getSettings()).appointments?.reminderOffsetsMinutes ?? [1440, 60];
    for (const minutes of offsets) {
      const delayMs = appt.startAt.getTime() - minutes * 60_000 - Date.now();
      if (delayMs <= 0) continue;
      const jobId = `appt-reminder:${appt._id}:${appt.startAt.valueOf()}:${minutes}`;
      await enqueue('appointment.reminder', { appointmentId: String(appt._id), startAt: appt.startAt.toISOString(), minutes }, { jobId, delayMs });
      ids.push(jobId);
    }
  }
  await Appointment.updateOne({ _id: appt._id }, { $set: { reminderJobIds: ids } });
}

/** Job "appointment.reminder". */
export async function sendReminder({ appointmentId, startAt, minutes }) {
  const appt = await Appointment.findById(appointmentId).lean();
  if (!appt || !CONFIRMED.includes(appt.status) || appt.startAt.toISOString() !== startAt) return; // changed meanwhile
  const [host, tz] = await Promise.all([AppointmentHost.findById(appt.hostId).setOptions({ withDeleted: true }).lean(), timezone()]);
  await sendEmail({
    to: appt.bookedBy.email,
    templateKey: 'appointment_reminder',
    toType: appt.bookedBy.type === 'student' ? 'guardian' : 'visitor',
    toId: appt.bookedBy.studentId,
    data: {
      name: appt.bookedBy.name,
      hostName: host.name,
      when: formatDateTime(appt.startAt, tz),
      location: appt.mode === 'online' ? undefined : host.location,
      meetingLink: appt.mode === 'online' ? appt.meetingLink : undefined,
    },
    idempotencyKey: `appt-reminder:${appt._id}:${startAt}:${minutes}`,
  });
}
