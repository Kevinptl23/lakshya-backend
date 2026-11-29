import { inTransaction } from '../../config/db.js';
import { Appointment, AppointmentHost, AppointmentBlockedTime, StaffUser, Student } from '../../models/index.js';
import { APPOINTMENT_ACTIVE_STATUS } from '../../models/constants.js';
import { audit } from '../../core/audit.js';
import { createCrud } from '../../core/crud.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { paginationMeta } from '../../core/http.js';
import { escapeRegex } from '../../core/validators.js';
import { buildWorkbook, safeCell } from '../../lib/excel.js';
import { localDateString, localDayRange, formatDateTime } from '../../lib/time.js';
import { timezone } from '../settings/settings.service.js';
import { daySlots, findSlot } from './slots.service.js';
import { notifyBooker, notifyStaff, planReminders, icsFor, STATUS_LABELS } from './appointments.notify.js';

/**
 * Appointment booking.
 *
 *   requested ─approve─▶ approved ─complete─▶ completed
 *       │                   ├─no-show─▶ no_show
 *       │                   └─reschedule (staff)─▶ rescheduled
 *       ├─propose new time─▶ proposed ─accept (booker)─▶ approved
 *       ├─reject─▶ rejected
 *       └─cancel (anyone, while active)─▶ cancelled
 *
 * No double booking: a unique index on (host, start time) for active appointments makes the
 * database refuse a second booking of the same slot → 409 SLOT_TAKEN.
 */
const SLOT_TAKEN = () => new AppError(409, 'SLOT_TAKEN', 'This time was just booked by someone else. Please choose another.');
const MAX_OPEN_PER_BOOKER = 3;

// ── Hosts ───────────────────────────────────────────────────────────────────
const hostDTO = (h) => ({
  id: h._id,
  type: h.type,
  name: h.name,
  description: h.description ?? '',
  staffUserIds: h.staffUserIds ?? [],
  email: h.email ?? null,
  weeklyHours: h.weeklyHours,
  slotMinutes: h.slotMinutes,
  bufferMinutes: h.bufferMinutes,
  dailyLimit: h.dailyLimit ?? null,
  minNoticeHours: h.minNoticeHours,
  maxDaysAhead: h.maxDaysAhead,
  allowedBookers: h.allowedBookers,
  purposes: h.purposes,
  meetingMode: h.meetingMode,
  location: h.location ?? null,
  requiresApproval: h.requiresApproval,
  active: h.active,
  order: h.order,
});

/** What students and visitors may see (no staff ids or internal email). */
export const publicHostDTO = ({ staffUserIds, email, dailyLimit, active, order, ...rest }) => rest;

export const hosts = createCrud({
  Model: AppointmentHost,
  name: 'appointment_host',
  label: 'Host',
  toDTO: hostDTO,
  cacheTags: [],
  hooks: {
    async beforeSave(data) {
      if (data.staffUserIds?.length && (await StaffUser.countDocuments({ _id: { $in: data.staffUserIds } })) !== new Set(data.staffUserIds).size) {
        throw badRequest('One of the staff members was not found', 'STAFF_NOT_FOUND');
      }
      return data;
    },
  },
});

export async function bookableHosts(bookerType) {
  const rows = await AppointmentHost.find({ active: true, allowedBookers: bookerType }).sort({ order: 1, name: 1 }).lean();
  return rows.map((h) => publicHostDTO(hostDTO(h)));
}

async function activeHost(hostId, bookerType) {
  const host = await AppointmentHost.findOne({ _id: hostId, active: true }).lean();
  if (!host || (bookerType && !host.allowedBookers.includes(bookerType))) throw notFound('This person or office does not take appointments', 'HOST_NOT_FOUND');
  return host;
}

export async function slotsFor(hostId, dateStr, { bookerType, staffBooking = false } = {}) {
  const host = await activeHost(hostId, bookerType);
  const { slots, reason } = await daySlots(host, dateStr, { timezone: await timezone(), staffBooking });
  return { date: dateStr, slotMinutes: host.slotMinutes, reason: reason ?? null, slots };
}

// ── Blocked time ────────────────────────────────────────────────────────────
export const blocks = createCrud({
  Model: AppointmentBlockedTime,
  name: 'appointment_block',
  label: 'Blocked time',
  cacheTags: [],
  toDTO: (b) => ({ id: b._id, hostId: b.hostId ?? null, startAt: b.startAt, endAt: b.endAt, reason: b.reason ?? null }),
  hooks: {
    async beforeSave(data) {
      if (data.hostId && !(await AppointmentHost.exists({ _id: data.hostId }))) throw badRequest('Host not found', 'HOST_NOT_FOUND');
      return data;
    },
  },
});

export const listBlocks = ({ page, limit, hostId, from }) =>
  blocks.list({ filter: { ...(hostId ? { hostId } : {}), ...(from ? { endAt: { $gte: from } } : {}) }, sort: { startAt: 1 }, page, limit });

// ── Appointments: views ─────────────────────────────────────────────────────
async function appointmentDTOs(rows, { forStaff = true } = {}) {
  const hostsById = new Map(
    (await AppointmentHost.find({ _id: { $in: rows.map((r) => r.hostId) } }).setOptions({ withDeleted: true }).select('name location').lean()).map((h) => [String(h._id), h]),
  );
  return rows.map((a) => ({
    id: a._id,
    host: { id: a.hostId, name: hostsById.get(String(a.hostId))?.name ?? null, location: hostsById.get(String(a.hostId))?.location ?? null },
    startAt: a.startAt,
    endAt: a.endAt,
    status: a.status,
    statusLabel: STATUS_LABELS[a.status],
    bookedBy: forStaff ? a.bookedBy : { type: a.bookedBy.type, name: a.bookedBy.name },
    purpose: a.purpose,
    message: a.message ?? null,
    mode: a.mode,
    meetingLink: a.meetingLink ?? null,
    proposedSlot: a.proposedSlot?.startAt ? a.proposedSlot : null,
    cancelReason: a.cancelReason ?? null,
    ...(forStaff
      ? { internalNotes: a.internalNotes ?? null, history: a.history }
      : { history: a.history.map(({ to, at, note }) => ({ status: to, at, note: note ?? null })) }),
    createdAt: a.createdAt,
  }));
}

const one = async (doc, opts) => (await appointmentDTOs([doc.toObject ? doc.toObject() : doc], opts))[0];

async function findOrFail(id, filter = {}) {
  const appt = await Appointment.findOne({ _id: id, ...filter });
  if (!appt) throw notFound('Appointment not found');
  return appt;
}

function listFilter({ status, hostId, from, to, q }) {
  const filter = {};
  if (status) filter.status = status;
  if (hostId) filter.hostId = hostId;
  if (from || to) filter.startAt = { ...(from ? { $gte: from } : {}), ...(to ? { $lt: to } : {}) };
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ 'bookedBy.name': rx }, { 'bookedBy.email': rx }, { 'bookedBy.phone': rx }, { purpose: rx }];
  }
  return filter;
}

export async function listAppointments({ page, limit, ...query }) {
  const filter = listFilter(query);
  const [rows, total] = await Promise.all([
    Appointment.find(filter).sort({ startAt: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    Appointment.countDocuments(filter),
  ]);
  return { items: await appointmentDTOs(rows), meta: paginationMeta({ page, limit }, total) };
}

export const getAppointment = async (id) => one(await findOrFail(id));

/** Week / month view: appointments grouped by local date. */
export async function calendar({ from, to, hostId }) {
  const tz = await timezone();
  const filter = { startAt: { $gte: from, $lt: to }, status: { $in: [...APPOINTMENT_ACTIVE_STATUS, 'completed', 'no_show'] } };
  if (hostId) filter.hostId = hostId;
  const items = await appointmentDTOs(await Appointment.find(filter).sort({ startAt: 1 }).limit(2000).lean());
  const days = new Map();
  for (const item of items) {
    const day = localDateString(item.startAt, tz);
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(item);
  }
  return { timezone: tz, days: [...days].map(([date, appointments]) => ({ date, appointments })) };
}

export async function exportAppointments(query) {
  const [rows, tz] = await Promise.all([Appointment.find(listFilter(query)).sort({ startAt: 1 }).limit(50000).lean(), timezone()]);
  const items = await appointmentDTOs(rows);
  return buildWorkbook([
    {
      name: 'Appointments',
      columns: [
        { header: 'When', key: 'when', width: 22 },
        { header: 'With', key: 'host', width: 25 },
        { header: 'Status', key: 'status' },
        { header: 'Booked by', key: 'name', width: 25 },
        { header: 'Type', key: 'type' },
        { header: 'Email', key: 'email', width: 30 },
        { header: 'Phone', key: 'phone' },
        { header: 'Purpose', key: 'purpose', width: 40 },
      ],
      rows: items.map((a) => ({
        when: formatDateTime(a.startAt, tz),
        host: safeCell(a.host.name ?? ''),
        status: a.status,
        name: safeCell(a.bookedBy.name),
        type: a.bookedBy.type,
        email: safeCell(a.bookedBy.email ?? ''),
        phone: safeCell(a.bookedBy.phone ?? ''),
        purpose: safeCell(a.purpose),
      })),
    },
  ]);
}

// ── Booking ─────────────────────────────────────────────────────────────────

/**
 * Check the slot, then insert inside a transaction that also enforces the daily limit.
 * The unique index turns a race between two bookings into SLOT_TAKEN for the second one.
 */
async function bookSlot(host, { startAt, bookedBy, purpose, message, mode, meetingLink, status, actor }) {
  const tz = await timezone();
  const staffBooking = bookedBy.type === 'admin';
  const slot = await findSlot(host, startAt, { timezone: tz, staffBooking });
  if (!slot) throw badRequest('Choose one of the offered times', 'INVALID_SLOT');
  if (!slot.available) {
    if (slot.reason === 'BOOKED') throw SLOT_TAKEN();
    if (slot.reason === 'DAILY_LIMIT_REACHED') throw new AppError(409, 'DAILY_LIMIT_REACHED', 'No more appointments can be booked on this day');
    throw badRequest('This time is not available', slot.reason ?? 'SLOT_UNAVAILABLE');
  }
  if (host.purposes?.length && !host.purposes.includes(purpose)) throw badRequest('Choose one of the listed purposes', 'INVALID_PURPOSE');

  const { start, end } = localDayRange(localDateString(startAt, tz), tz);
  const finalMode = host.meetingMode === 'both' ? mode ?? 'in_person' : host.meetingMode;
  let created;
  try {
    await inTransaction(async (session) => {
      if (host.dailyLimit && !staffBooking) {
        const sameDay = await Appointment.countDocuments({ hostId: host._id, holdsSlot: true, startAt: { $gte: start, $lt: end } }).session(session);
        if (sameDay >= host.dailyLimit) throw new AppError(409, 'DAILY_LIMIT_REACHED', 'No more appointments can be booked on this day');
      }
      [created] = await Appointment.create(
        [
          {
            hostId: host._id,
            startAt: slot.startAt,
            endAt: slot.endAt,
            bookedBy,
            purpose,
            message,
            mode: finalMode,
            meetingLink,
            status,
            history: [{ to: status, by: actor.id, byType: actor.type }],
            createdBy: actor.type === 'staff' ? actor.id : undefined,
          },
        ],
        { session },
      );
    });
  } catch (err) {
    if (err.code === 11000) throw SLOT_TAKEN();
    throw err;
  }
  return created;
}

async function afterBooking(appt) {
  await notifyBooker(appt);
  if (appt.status === 'requested') await notifyStaff(appt);
  await planReminders(appt);
}

async function assertOpenLimit(filter) {
  const open = await Appointment.countDocuments({ ...filter, holdsSlot: true, startAt: { $gte: new Date() } });
  if (open >= MAX_OPEN_PER_BOOKER) throw conflict(`You already have ${open} upcoming appointments. Cancel one to book another.`, 'TOO_MANY_OPEN');
}

export async function bookAsStudent(studentId, data, ctx) {
  const host = await activeHost(data.hostId, 'student');
  const student = await Student.findById(studentId).select('firstName lastName guardians').lean();
  if (!student) throw notFound('Account not found', 'ACCOUNT_NOT_FOUND');
  await assertOpenLimit({ 'bookedBy.studentId': student._id });
  const guardian = student.guardians.find((g) => g.isPrimary) ?? student.guardians[0];
  const appt = await bookSlot(host, {
    ...data,
    bookedBy: {
      type: 'student',
      studentId: student._id,
      name: guardian?.name ?? [student.firstName, student.lastName].filter(Boolean).join(' '),
      email: guardian?.email,
      phone: guardian?.phone,
    },
    status: host.requiresApproval ? 'requested' : 'approved',
    actor: { id: student._id, type: 'student' },
  });
  await afterBooking(appt);
  await audit(ctx, { action: 'appointment.book', entity: 'Appointment', entityId: appt._id });
  return one(appt, { forStaff: false });
}

/** Visitor with a verified email (visitor token). */
export async function bookAsVisitor(email, { name, phone, ...data }) {
  const host = await activeHost(data.hostId, 'visitor');
  await assertOpenLimit({ 'bookedBy.email': email });
  const appt = await bookSlot(host, {
    ...data,
    bookedBy: { type: 'visitor', name, email, phone },
    status: host.requiresApproval ? 'requested' : 'approved',
    actor: { type: 'visitor' },
  });
  await afterBooking(appt);
  return one(appt, { forStaff: false });
}

/** Staff book on someone's behalf (phone / walk-in). Confirmed straight away. */
export async function bookAsStaff({ studentId, name, email, phone, ...data }, ctx) {
  const host = await activeHost(data.hostId);
  let bookedBy = { type: 'admin', staffUserId: ctx.actor.id, name, email, phone };
  if (studentId) {
    const student = await Student.findById(studentId).select('firstName lastName guardians').lean();
    if (!student) throw badRequest('Student not found', 'STUDENT_NOT_FOUND');
    const g = student.guardians.find((x) => x.isPrimary) ?? student.guardians[0];
    bookedBy = { ...bookedBy, studentId, name: name ?? g?.name ?? student.firstName, email: email ?? g?.email, phone: phone ?? g?.phone };
  }
  const appt = await bookSlot(host, { ...data, bookedBy, status: 'approved', actor: ctx.actor });
  await afterBooking(appt);
  await audit(ctx, { action: 'appointment.create', entity: 'Appointment', entityId: appt._id, after: appt });
  return one(appt);
}

// ── Status changes ──────────────────────────────────────────────────────────
function assertFrom(appt, allowed, action) {
  if (!allowed.includes(appt.status)) throw conflict(`An appointment that is "${appt.status}" cannot be ${action}`, 'INVALID_TRANSITION');
}

async function transition(appt, to, ctx, { note, extra = {}, notify = true, previousStartAt } = {}) {
  const from = appt.status;
  appt.set({ status: to, ...extra });
  appt.history.push({ from, to, by: ctx.actor.id, byType: ctx.actor.type, note, previousStartAt });
  if (ctx.actor.type === 'staff') appt.updatedBy = ctx.actor.id;
  await appt.save();
  if (notify) await notifyBooker(appt, { note });
  await planReminders(appt);
  await audit(ctx, { action: `appointment.${to}`, entity: 'Appointment', entityId: appt._id, meta: { from, to, note } });
  return appt;
}

/**
 * Move to a new slot: validated like a new booking; the unique index still prevents double booking.
 * skipRules: staff moves, or a time the school itself proposed (notice / window rules do not apply).
 */
async function moveTo(appt, startAt, ctx, to, { note, skipRules = ctx.actor.type === 'staff' } = {}) {
  const host = await activeHost(appt.hostId);
  const slot = await findSlot(host, startAt, { timezone: await timezone(), staffBooking: skipRules, excludeAppointmentId: appt._id });
  if (!slot) throw badRequest('Choose one of the offered times', 'INVALID_SLOT');
  if (!slot.available) throw slot.reason === 'BOOKED' ? SLOT_TAKEN() : badRequest('This time is not available', slot.reason ?? 'SLOT_UNAVAILABLE');
  try {
    await transition(appt, to, ctx, {
      note,
      previousStartAt: appt.startAt,
      extra: { startAt: slot.startAt, endAt: slot.endAt, proposedSlot: undefined },
    });
  } catch (err) {
    if (err.code === 11000) throw SLOT_TAKEN();
    throw err;
  }
  if (to === 'requested') await notifyStaff(appt);
  return appt;
}

// Staff
export const approve = async (id, { note }, ctx) => {
  const appt = await findOrFail(id);
  assertFrom(appt, ['requested'], 'approved');
  return one(await transition(appt, 'approved', ctx, { note }));
};
export const reject = async (id, { reason }, ctx) => {
  const appt = await findOrFail(id);
  assertFrom(appt, ['requested', 'proposed'], 'rejected');
  return one(await transition(appt, 'rejected', ctx, { note: reason, extra: { cancelReason: reason } }));
};
export async function propose(id, { startAt, note }, ctx) {
  const appt = await findOrFail(id);
  assertFrom(appt, ['requested'], 'given a new time');
  const host = await activeHost(appt.hostId);
  const slot = await findSlot(host, startAt, { timezone: await timezone(), staffBooking: true, excludeAppointmentId: appt._id });
  if (!slot?.available) throw slot?.reason === 'BOOKED' ? SLOT_TAKEN() : badRequest('Choose one of the free times', 'INVALID_SLOT');
  return one(await transition(appt, 'proposed', ctx, { note, extra: { proposedSlot: { startAt: slot.startAt, endAt: slot.endAt } } }));
}
export const reschedule = async (id, { startAt, note }, ctx) => {
  const appt = await findOrFail(id);
  assertFrom(appt, ['approved', 'rescheduled'], 'rescheduled');
  return one(await moveTo(appt, startAt, ctx, 'rescheduled', { note }));
};
export const complete = async (id, { note }, ctx) => {
  const appt = await findOrFail(id);
  assertFrom(appt, ['approved', 'rescheduled'], 'completed');
  return one(await transition(appt, 'completed', ctx, { note, notify: false }));
};
export const noShow = async (id, { note }, ctx) => {
  const appt = await findOrFail(id);
  assertFrom(appt, ['approved', 'rescheduled'], 'marked as missed');
  if (appt.startAt > new Date()) throw badRequest('The appointment has not started yet', 'NOT_STARTED');
  return one(await transition(appt, 'no_show', ctx, { note, notify: false }));
};
export const cancelByStaff = async (id, { reason }, ctx) => {
  const appt = await findOrFail(id);
  assertFrom(appt, APPOINTMENT_ACTIVE_STATUS, 'cancelled');
  return one(await transition(appt, 'cancelled', ctx, { note: reason, extra: { cancelReason: reason } }));
};
export async function updateNotes(id, data, ctx) {
  const appt = await findOrFail(id);
  appt.set({ ...data, meetingLink: data.meetingLink === null ? undefined : data.meetingLink ?? appt.meetingLink, updatedBy: ctx.actor.id });
  await appt.save();
  return one(appt);
}

// Student (own appointments only)
const own = (studentId) => ({ 'bookedBy.studentId': studentId });

export async function studentAppointments(studentId) {
  const rows = await Appointment.find(own(studentId)).sort({ startAt: -1 }).limit(100).lean();
  return appointmentDTOs(rows, { forStaff: false });
}
export async function studentCancel(studentId, id, { reason }, ctx) {
  const appt = await findOrFail(id, own(studentId));
  assertFrom(appt, APPOINTMENT_ACTIVE_STATUS, 'cancelled');
  return one(await transition(appt, 'cancelled', ctx, { note: reason, extra: { cancelReason: reason } }), { forStaff: false });
}
export async function studentAcceptProposal(studentId, id, ctx) {
  const appt = await findOrFail(id, own(studentId));
  assertFrom(appt, ['proposed'], 'accepted');
  if (!appt.proposedSlot?.startAt) throw badRequest('There is no proposed time', 'NO_PROPOSAL');
  return one(await moveTo(appt, appt.proposedSlot.startAt, ctx, 'approved', { skipRules: true }), { forStaff: false });
}
export async function studentRescheduleRequest(studentId, id, { startAt, note }, ctx) {
  const appt = await findOrFail(id, own(studentId));
  assertFrom(appt, ['requested', 'approved', 'rescheduled'], 'moved');
  return one(await moveTo(appt, startAt, ctx, 'requested', { note }), { forStaff: false });
}
export async function studentIcs(studentId, id) {
  const appt = await findOrFail(id, own(studentId));
  if (!['approved', 'rescheduled'].includes(appt.status)) throw forbidden('Only confirmed appointments can be added to a calendar', 'NOT_CONFIRMED');
  const host = await AppointmentHost.findById(appt.hostId).setOptions({ withDeleted: true }).lean();
  return icsFor(appt, host);
}
