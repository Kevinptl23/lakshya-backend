import { Student, SchoolClass, AcademicYear, UploadedFile } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';
import { paginationMeta } from '../../core/http.js';
import { escapeRegex, toSort } from '../../core/validators.js';
import { isoDay } from '../../lib/time.js';
import { buildWorkbook, safeCell } from '../../lib/excel.js';
import { revokeSessions } from '../auth/auth.service.js';
import { saveUploadedFile, privateFileUrl } from '../media/file.service.js';

export const fullName = (s) => [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ');

// ── Lookups (class and year names for lists) ────────────────────────────────
export async function lookupMaps() {
  const [classes, years] = await Promise.all([SchoolClass.find().select('name order divisions').lean(), AcademicYear.find().select('label').lean()]);
  return {
    classes: new Map(classes.map((c) => [String(c._id), c])),
    years: new Map(years.map((y) => [String(y._id), y])),
  };
}

const enrollmentDTO = (e, maps) =>
  e?.classId
    ? {
        academicYear: { id: e.academicYearId, label: maps.years.get(String(e.academicYearId))?.label ?? null },
        class: { id: e.classId, name: maps.classes.get(String(e.classId))?.name ?? null },
        division: e.division ?? null,
        rollNo: e.rollNo ?? null,
        ...(e.result ? { result: e.result } : {}),
      }
    : null;

export function studentDTO(s, maps) {
  return {
    id: s._id,
    admissionNo: s.admissionNo,
    grNo: s.grNo ?? null,
    firstName: s.firstName,
    middleName: s.middleName ?? null,
    lastName: s.lastName ?? null,
    name: fullName(s),
    dob: isoDay(s.dob),
    gender: s.gender ?? null,
    admissionDate: isoDay(s.admissionDate),
    current: enrollmentDTO(s.current, maps),
    history: (s.history ?? []).map((h) => enrollmentDTO(h, maps)),
    guardians: (s.guardians ?? []).map(({ relation, name, email, phone, isPrimary, emailVerified }) => ({ relation, name, email: email ?? null, phone: phone ?? null, isPrimary, emailVerified })),
    address: s.address ?? null,
    extra: s.extra ?? {},
    hasPhoto: Boolean(s.photoFileId),
    status: s.status,
    leftAt: s.leftAt ?? null,
    portal: {
      passwordSet: Boolean(s.auth?.passwordSetAt),
      isLocked: Boolean(s.auth?.lockedUntil && s.auth.lockedUntil > new Date()),
      lastLoginAt: s.auth?.lastLoginAt ?? null,
    },
    communicationPrefs: s.communicationPrefs ?? { announcements: true },
    deletedAt: s.deletedAt ?? null,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

async function findOrFail(id, { withDeleted = false } = {}) {
  const student = await Student.findById(id).setOptions({ withDeleted });
  if (!student) throw notFound('Student not found');
  return student;
}

/** Year exists, class exists and is active, division belongs to the class. */
export async function assertEnrollment({ academicYearId, classId, division }) {
  const [year, cls] = await Promise.all([AcademicYear.exists({ _id: academicYearId }), SchoolClass.findById(classId).lean()]);
  if (!year) throw badRequest('Academic year not found', 'YEAR_NOT_FOUND');
  if (!cls) throw badRequest('Class not found', 'CLASS_NOT_FOUND');
  if (division && !cls.divisions.includes(division)) {
    throw badRequest(`Division ${division} does not exist in ${cls.name}`, 'DIVISION_NOT_FOUND');
  }
  return cls;
}

/** Exactly one primary guardian (the first one if none is marked). */
const normalizeGuardians = (guardians) => {
  if (!guardians?.length) return guardians;
  const primary = Math.max(0, guardians.findIndex((g) => g.isPrimary));
  return guardians.map((g, i) => ({ ...g, isPrimary: i === primary }));
};

// ── List / view ─────────────────────────────────────────────────────────────
export function studentFilter({ q, academicYearId, classId, division, status }) {
  const filter = {};
  if (academicYearId) filter['current.academicYearId'] = academicYearId;
  if (classId) filter['current.classId'] = classId;
  if (division) filter['current.division'] = division;
  if (status) filter.status = status;
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ admissionNo: rx }, { firstName: rx }, { lastName: rx }, { grNo: rx }];
  }
  return filter;
}

export async function listStudents({ page, limit, sort, ...query }) {
  const filter = studentFilter(query);
  const [rows, total, maps] = await Promise.all([
    Student.find(filter).sort({ ...toSort(sort), _id: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    Student.countDocuments(filter),
    lookupMaps(),
  ]);
  return { items: rows.map((s) => studentDTO(s, maps)), meta: paginationMeta({ page, limit }, total) };
}

export async function getStudent(id) {
  const student = await findOrFail(id, { withDeleted: true });
  return studentDTO(student.toObject(), await lookupMaps());
}

// ── Create / update / delete ────────────────────────────────────────────────
export async function createStudent(data, ctx) {
  const existing = await Student.findOne({ admissionNo: data.admissionNo }).setOptions({ withDeleted: true }).select('deletedAt').lean();
  if (existing) {
    throw conflict(
      existing.deletedAt ? 'This admission number belongs to a deleted student. Restore that record instead.' : 'A student with this admission number already exists',
      'ADMISSION_NO_EXISTS',
    );
  }
  if (data.current) await assertEnrollment(data.current);

  const student = await Student.create({ ...data, guardians: normalizeGuardians(data.guardians), createdBy: ctx.actor.id, updatedBy: ctx.actor.id });
  await audit(ctx, { action: 'student.create', entity: 'Student', entityId: student._id, after: student });
  return getStudent(student._id);
}

export async function updateStudent(id, data, ctx) {
  const student = await findOrFail(id);
  if (data.admissionNo && data.admissionNo !== student.admissionNo) {
    if (await Student.exists({ admissionNo: data.admissionNo }).setOptions({ withDeleted: true })) {
      throw conflict('A student with this admission number already exists', 'ADMISSION_NO_EXISTS');
    }
  }
  if (data.current) await assertEnrollment(data.current);

  const before = student.toObject();
  const { current, guardians, ...rest } = data;
  student.set({ ...rest, updatedBy: ctx.actor.id });
  if (current !== undefined) student.current = current ?? undefined;
  if (guardians !== undefined) student.guardians = normalizeGuardians(guardians);
  if (data.status === 'left' && before.status !== 'left') student.leftAt = new Date();
  if (data.status === 'active') student.leftAt = undefined;
  await student.save();

  await audit(ctx, { action: 'student.update', entity: 'Student', entityId: student._id, before, after: student });
  return getStudent(student._id);
}

export async function deleteStudent(id, ctx) {
  const student = await findOrFail(id);
  await student.softDelete(ctx.actor.id);
  await revokeSessions({ id: student._id, type: 'student' });
  await audit(ctx, { action: 'student.delete', entity: 'Student', entityId: student._id, before: student });
}

export async function restoreStudent(id, ctx) {
  const student = await findOrFail(id, { withDeleted: true });
  if (!student.deletedAt) throw badRequest('This student is not deleted', 'NOT_DELETED');
  await student.restore(ctx.actor.id);
  await audit(ctx, { action: 'student.restore', entity: 'Student', entityId: student._id });
  return getStudent(student._id);
}

/** Forgotten login: the student/parent does the first login (admission no. + DOB) again. */
export async function resetCredentials(id, ctx) {
  const student = await findOrFail(id);
  await Student.updateOne(
    { _id: student._id },
    {
      $unset: { 'auth.passwordHash': 1, 'auth.passwordSetAt': 1 },
      $set: { 'auth.failedAttempts': 0, 'auth.lockedUntil': null, updatedBy: ctx.actor.id },
      $inc: { 'auth.tokenVersion': 1 },
    },
  );
  const sessionsEnded = await revokeSessions({ id: student._id, type: 'student' });
  await audit(ctx, { action: 'student.reset_credentials', entity: 'Student', entityId: student._id, meta: { sessionsEnded } });
  return { message: 'Login reset. The parent can now use first-time login with the admission number and date of birth.', sessionsEnded };
}

// ── Photo (private: only staff and the student see it) ──────────────────────
export async function setPhoto(id, file, ctx) {
  const student = await findOrFail(id);
  const saved = await saveUploadedFile(file, {
    visibility: 'private',
    folder: 'students',
    owner: { type: 'Student', id: student._id },
    uploadedBy: { id: ctx.actor.id, type: 'staff' },
  });
  const previous = student.photoFileId;
  student.photoFileId = saved._id;
  student.updatedBy = ctx.actor.id;
  await student.save();
  if (previous) await UploadedFile.updateOne({ _id: previous }, { $set: { deletedAt: new Date() } });
  await audit(ctx, { action: 'student.photo', entity: 'Student', entityId: student._id });
  return photoUrl(student._id);
}

export async function photoUrl(id) {
  const student = await findOrFail(id, { withDeleted: true });
  const file = student.photoFileId && (await UploadedFile.findById(student.photoFileId).lean());
  if (!file) throw notFound('No photo uploaded', 'NO_PHOTO');
  return privateFileUrl(file);
}

// ── Export ──────────────────────────────────────────────────────────────────
export async function exportStudents(query) {
  const [rows, maps] = await Promise.all([Student.find(studentFilter(query)).sort({ admissionNo: 1 }).limit(50000).lean(), lookupMaps()]);
  const guardianOf = (s, relation) => s.guardians?.find((g) => g.relation === relation) ?? {};
  return buildWorkbook([
    {
      name: 'Students',
      columns: [
        { header: 'Admission No', key: 'admissionNo' },
        { header: 'GR No', key: 'grNo' },
        { header: 'Name', key: 'name', width: 30 },
        { header: 'Date of Birth', key: 'dob' },
        { header: 'Gender', key: 'gender' },
        { header: 'Class', key: 'class' },
        { header: 'Division', key: 'division' },
        { header: 'Roll No', key: 'rollNo' },
        { header: 'Father Name', key: 'fatherName', width: 25 },
        { header: 'Father Phone', key: 'fatherPhone' },
        { header: 'Mother Name', key: 'motherName', width: 25 },
        { header: 'Mother Phone', key: 'motherPhone' },
        { header: 'Primary Email', key: 'email', width: 30 },
        { header: 'Status', key: 'status' },
      ],
      rows: rows.map((s) => ({
        admissionNo: s.admissionNo,
        grNo: safeCell(s.grNo ?? ''),
        name: safeCell(fullName(s)),
        dob: isoDay(s.dob),
        gender: s.gender ?? '',
        class: maps.classes.get(String(s.current?.classId))?.name ?? '',
        division: s.current?.division ?? '',
        rollNo: safeCell(s.current?.rollNo ?? ''),
        fatherName: safeCell(guardianOf(s, 'father').name ?? ''),
        fatherPhone: safeCell(guardianOf(s, 'father').phone ?? ''),
        motherName: safeCell(guardianOf(s, 'mother').name ?? ''),
        motherPhone: safeCell(guardianOf(s, 'mother').phone ?? ''),
        email: safeCell((s.guardians?.find((g) => g.isPrimary) ?? s.guardians?.[0])?.email ?? ''),
        status: s.status,
      })),
    },
  ]);
}
