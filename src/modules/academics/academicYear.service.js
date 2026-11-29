import { AcademicYear, Student, Exam, Result, LeavingCertificate } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';

const toDTO = (y) => ({
  id: y._id,
  label: y.label,
  startDate: y.startDate,
  endDate: y.endDate,
  isCurrent: y.isCurrent,
  createdAt: y.createdAt,
  updatedAt: y.updatedAt,
});

/** Label, dates and overlap rules, checked on the final (merged) values. */
async function assertValidYear({ label, startDate, endDate }, excludeId) {
  if (endDate <= startDate) throw badRequest('End date must be after start date', 'INVALID_DATES');
  if (Number(label.slice(0, 4)) !== startDate.getUTCFullYear()) {
    throw badRequest(`Start date must be in ${label.slice(0, 4)} for academic year ${label}`, 'LABEL_DATE_MISMATCH');
  }
  if ((endDate - startDate) / 86400000 > 400) throw badRequest('An academic year cannot be longer than 400 days', 'INVALID_DATES');

  const filter = { _id: { $ne: excludeId }, startDate: { $lt: endDate }, endDate: { $gt: startDate } };
  const overlapping = await AcademicYear.findOne(filter).select('label').lean();
  if (overlapping) throw conflict(`Dates overlap with academic year ${overlapping.label}`, 'YEAR_OVERLAP');

  const sameLabel = await AcademicYear.exists({ label, _id: { $ne: excludeId } });
  if (sameLabel) throw conflict(`Academic year ${label} already exists`, 'YEAR_EXISTS');
}

async function findOrFail(id) {
  const year = await AcademicYear.findById(id);
  if (!year) throw notFound('Academic year not found');
  return year;
}

export async function listYears() {
  const years = await AcademicYear.find().sort({ startDate: -1 }).lean();
  return years.map(toDTO);
}

export async function getYear(id) {
  return toDTO(await findOrFail(id));
}

export async function getCurrentYear() {
  const year = await AcademicYear.findOne({ isCurrent: true }).lean();
  if (!year) throw notFound('No current academic year is set', 'NO_CURRENT_YEAR');
  return toDTO(year);
}

export async function createYear({ isCurrent, ...data }, ctx) {
  await assertValidYear(data);
  const isFirst = (await AcademicYear.estimatedDocumentCount()) === 0;

  const year = await AcademicYear.create({ ...data, createdBy: ctx.actor.id, updatedBy: ctx.actor.id });
  await audit(ctx, { action: 'academic_year.create', entity: 'AcademicYear', entityId: year._id, after: year });

  // The very first year automatically becomes current.
  if (isCurrent || isFirst) return setCurrentYear(year._id, ctx);
  return toDTO(year);
}

export async function updateYear(id, data, ctx) {
  const year = await findOrFail(id);
  const merged = { label: year.label, startDate: year.startDate, endDate: year.endDate, ...data };
  await assertValidYear(merged, year._id);

  const before = year.toObject();
  year.set({ ...data, updatedBy: ctx.actor.id });
  await year.save();
  await audit(ctx, { action: 'academic_year.update', entity: 'AcademicYear', entityId: year._id, before, after: year });
  return toDTO(year);
}

export async function setCurrentYear(id, ctx) {
  const year = await findOrFail(id);
  if (!year.isCurrent) {
    const previous = await AcademicYear.findOne({ isCurrent: true }).select('_id label').lean();
    await AcademicYear.updateMany({ isCurrent: true }, { $set: { isCurrent: false, updatedBy: ctx.actor.id } });
    await AcademicYear.updateOne({ _id: year._id }, { $set: { isCurrent: true, updatedBy: ctx.actor.id } });
    await audit(ctx, {
      action: 'academic_year.set_current',
      entity: 'AcademicYear',
      entityId: year._id,
      meta: { from: previous?.label ?? null, to: year.label },
    });
  }
  return getYear(year._id);
}

export async function deleteYear(id, ctx) {
  const year = await findOrFail(id);
  if (year.isCurrent) throw badRequest('The current academic year cannot be deleted', 'YEAR_IS_CURRENT');

  const all = { withDeleted: true };
  const [students, exams, results, lcs] = await Promise.all([
    Student.exists({ $or: [{ 'current.academicYearId': id }, { 'history.academicYearId': id }] }).setOptions(all),
    Exam.exists({ academicYearId: id }).setOptions(all),
    Result.exists({ academicYearId: id }),
    LeavingCertificate.exists({ academicYearId: id }),
  ]);
  if (students || exams || results || lcs) {
    throw conflict('This academic year already has students, exams or certificates and cannot be deleted', 'YEAR_IN_USE');
  }

  await year.deleteOne();
  await audit(ctx, { action: 'academic_year.delete', entity: 'AcademicYear', entityId: year._id, before: year });
}
