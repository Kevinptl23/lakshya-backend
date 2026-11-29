import mongoose from 'mongoose';
import {
  Student,
  StaffUser,
  Alumni,
  Inquiry,
  LeavingCertificate,
  Appointment,
  AppointmentHost,
  EmailLog,
  JobApplication,
  AuditLog,
  LoginLog,
  DownloadLog,
  AcademicYear,
  SchoolClass,
  Result,
} from '../../models/index.js';
import { cached } from '../../core/cache.js';
import { badRequest } from '../../core/errors.js';
import { paginationMeta } from '../../core/http.js';
import { escapeRegex } from '../../core/validators.js';
import { localDayRange, localDateString } from '../../lib/time.js';
import { timezone } from '../settings/settings.service.js';

// ── Dashboard ───────────────────────────────────────────────────────────────
async function staffNames(ids) {
  const list = await StaffUser.find({ _id: { $in: ids.filter(Boolean) } }).setOptions({ withDeleted: true }).select('name').lean();
  return new Map(list.map((s) => [String(s._id), s.name]));
}

/** Numbers for the admin home screen (cached for one minute). */
export const dashboard = () =>
  cached('dashboard', 'summary', 60, async () => {
    const tz = await timezone();
    const today = localDayRange(localDateString(new Date(), tz), tz);
    const weekAgo = new Date(Date.now() - 7 * 86400000);
    const [students, staff, alumniPending, inquiriesNew, lcOpen, apptToday, apptRequests, emailsFailed, applicationsNew, recent] = await Promise.all([
      Student.countDocuments({ status: 'active' }),
      StaffUser.countDocuments({ status: 'active' }),
      Alumni.countDocuments({ status: 'pending', emailVerified: true }),
      Inquiry.countDocuments({ status: 'new' }),
      LeavingCertificate.countDocuments({ status: { $in: ['requested', 'under_review', 'approved'] } }),
      Appointment.countDocuments({ holdsSlot: true, startAt: { $gte: today.start, $lt: today.end } }),
      Appointment.countDocuments({ status: 'requested', startAt: { $gte: new Date() } }),
      EmailLog.countDocuments({ status: { $in: ['failed', 'bounced'] }, createdAt: { $gte: weekAgo } }),
      JobApplication.countDocuments({ status: 'new' }),
      AuditLog.find().sort({ createdAt: -1 }).limit(10).select('actorId actorType action entity entityId createdAt').lean(),
    ]);
    const names = await staffNames(recent.map((r) => r.actorId));
    return {
      counts: { students, staff, alumniPending, inquiriesNew, lcOpen, appointmentsToday: apptToday, appointmentRequests: apptRequests, emailsFailed7d: emailsFailed, applicationsNew },
      recentActivity: recent.map((r) => ({
        action: r.action,
        entity: r.entity,
        entityId: r.entityId ?? null,
        by: r.actorType === 'staff' ? names.get(String(r.actorId)) ?? 'Staff' : r.actorType,
        at: r.createdAt,
      })),
    };
  });

// ── Reports (table data; the route can also return it as Excel) ────────────
const range = ({ from, to }) => ({ ...(from ? { $gte: from } : {}), ...(to ? { $lt: to } : {}) });
const inRange = (field, q) => (q.from || q.to ? { [field]: range(q) } : {});

const REPORTS = {
  'students-by-class': {
    title: 'Students by class',
    async build({ academicYearId }) {
      const yearId = academicYearId ?? (await AcademicYear.findOne({ isCurrent: true }).select('_id').lean())?._id;
      const rows = await Student.aggregate([
        { $match: { status: 'active', 'current.academicYearId': yearId } },
        { $group: { _id: { classId: '$current.classId', division: '$current.division' }, students: { $sum: 1 } } },
      ]);
      const classes = new Map((await SchoolClass.find().lean()).map((c) => [String(c._id), c]));
      return {
        columns: ['Class', 'Division', 'Students'],
        rows: rows
          .map((r) => ({ cls: classes.get(String(r._id.classId)), division: r._id.division ?? '', students: r.students }))
          .sort((a, b) => (a.cls?.order ?? 0) - (b.cls?.order ?? 0) || a.division.localeCompare(b.division))
          .map((r) => [r.cls?.name ?? '?', r.division, r.students]),
      };
    },
  },
  inquiries: {
    title: 'Inquiries',
    async build(q) {
      const rows = await Inquiry.aggregate([{ $match: inRange('createdAt', q) }, { $group: { _id: { type: '$type', status: '$status' }, n: { $sum: 1 } } }]);
      return { columns: ['Type', 'Status', 'Count'], rows: rows.map((r) => [r._id.type, r._id.status, r.n]).sort() };
    },
  },
  appointments: {
    title: 'Appointments',
    async build(q) {
      const rows = await Appointment.aggregate([{ $match: inRange('startAt', q) }, { $group: { _id: { hostId: '$hostId', status: '$status' }, n: { $sum: 1 } } }]);
      const hosts = new Map((await AppointmentHost.find().setOptions({ withDeleted: true }).select('name').lean()).map((h) => [String(h._id), h.name]));
      return { columns: ['With', 'Status', 'Count'], rows: rows.map((r) => [hosts.get(String(r._id.hostId)) ?? '?', r._id.status, r.n]).sort() };
    },
  },
  emails: {
    title: 'Emails',
    async build(q) {
      const rows = await EmailLog.aggregate([{ $match: inRange('createdAt', q) }, { $group: { _id: { category: '$category', status: '$status' }, n: { $sum: 1 } } }]);
      return { columns: ['Category', 'Status', 'Count'], rows: rows.map((r) => [r._id.category, r._id.status, r.n]).sort() };
    },
  },
  downloads: {
    title: 'Result and certificate downloads',
    async build(q) {
      const tz = await timezone();
      const rows = await DownloadLog.aggregate([
        { $match: inRange('createdAt', q) },
        { $group: { _id: { day: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: tz } }, type: '$documentType' }, n: { $sum: 1 } } },
        { $sort: { '_id.day': 1 } },
      ]);
      return { columns: ['Date', 'Document', 'Downloads'], rows: rows.map((r) => [r._id.day, r._id.type === 'lc' ? 'Leaving certificate' : 'Result', r.n]) };
    },
  },
  results: {
    title: 'Results by exam',
    async build({ examId }) {
      if (!examId) throw badRequest('Choose an exam (examId)', 'EXAM_REQUIRED');
      const rows = await Result.aggregate([
        { $match: { examId: new mongoose.Types.ObjectId(String(examId)) } },
        { $group: { _id: { classId: '$classId', division: '$division', status: '$status' }, n: { $sum: 1 }, avg: { $avg: '$totals.percentage' } } },
      ]);
      const classes = new Map((await SchoolClass.find().lean()).map((c) => [String(c._id), c.name]));
      return {
        columns: ['Class', 'Division', 'Status', 'Students', 'Average %'],
        rows: rows.map((r) => [classes.get(String(r._id.classId)) ?? '?', r._id.division ?? '', r._id.status, r.n, r.avg === null ? '' : Math.round(r.avg * 100) / 100]).sort(),
      };
    },
  },
};

export const reportNames = Object.entries(REPORTS).map(([name, r]) => ({ name, title: r.title }));

export async function runReport(name, query) {
  const report = REPORTS[name];
  if (!report) throw badRequest('Unknown report', 'UNKNOWN_REPORT');
  return { name, title: report.title, ...(await report.build(query)) };
}

// ── Audit and login logs ────────────────────────────────────────────────────
export async function auditLogs({ page, limit, actorId, entity, entityId, action, from, to }) {
  const filter = {};
  if (actorId) filter.actorId = actorId;
  if (entity) filter.entity = entity;
  if (entityId) filter.entityId = entityId;
  if (action) filter.action = action;
  Object.assign(filter, inRange('createdAt', { from, to }));
  const [rows, total] = await Promise.all([AuditLog.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), AuditLog.countDocuments(filter)]);
  const names = await staffNames(rows.map((r) => r.actorId));
  return {
    items: rows.map((r) => ({
      id: r._id,
      action: r.action,
      entity: r.entity,
      entityId: r.entityId ?? null,
      actor: { id: r.actorId ?? null, type: r.actorType, name: r.actorType === 'staff' ? names.get(String(r.actorId)) ?? null : null },
      diff: r.diff,
      meta: r.meta ?? null,
      ip: r.ip ?? null,
      at: r.createdAt,
    })),
    meta: paginationMeta({ page, limit }, total),
  };
}

export async function loginLogs({ page, limit, principalType, success, identifier, from, to }) {
  const filter = {};
  if (principalType) filter.principalType = principalType;
  if (success !== undefined) filter.success = success;
  if (identifier) filter.identifier = new RegExp(`^${escapeRegex(identifier)}$`, 'i'); // emails are lower case, admission numbers upper case
  Object.assign(filter, inRange('createdAt', { from, to }));
  const [rows, total] = await Promise.all([LoginLog.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), LoginLog.countDocuments(filter)]);
  return {
    items: rows.map((r) => ({ id: r._id, principalType: r.principalType, principalId: r.principalId ?? null, identifier: r.identifier, success: r.success, reason: r.reason ?? null, method: r.method ?? null, ip: r.ip ?? null, userAgent: r.userAgent ?? null, at: r.createdAt })),
    meta: paginationMeta({ page, limit }, total),
  };
}
