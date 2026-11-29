import { Student, SchoolClass, AcademicYear } from '../../models/index.js';
import { inTransaction } from '../../config/db.js';
import { audit } from '../../core/audit.js';
import { badRequest } from '../../core/errors.js';

/**
 * End-of-year promotion for one class:
 *   promoted  → next class (by order), same division (or the first one), new academic year
 *   detained  → same class, new academic year
 *   left      → status "left", no current class
 *   last class (no next class) → status "alumni" (passed out)
 * Every student gets a history entry. Everything happens in ONE transaction:
 * either all students move or none do. Running it twice is safe (already moved students are skipped).
 */
export async function promoteClass({ fromAcademicYearId, toAcademicYearId, classId, divisions = [], exceptions = [], dryRun = false }, ctx) {
  const [fromYear, toYear, cls] = await Promise.all([
    AcademicYear.findById(fromAcademicYearId).lean(),
    AcademicYear.findById(toAcademicYearId).lean(),
    SchoolClass.findById(classId).lean(),
  ]);
  if (!fromYear || !toYear) throw badRequest('Academic year not found', 'YEAR_NOT_FOUND');
  if (toYear.startDate <= fromYear.startDate) throw badRequest('Students can only be promoted to a later academic year', 'INVALID_YEAR_ORDER');
  if (!cls) throw badRequest('Class not found', 'CLASS_NOT_FOUND');

  const nextClass = await SchoolClass.findOne({ order: { $gt: cls.order }, active: true }).sort({ order: 1 }).lean();

  const filter = { status: 'active', 'current.academicYearId': fromYear._id, 'current.classId': cls._id };
  if (divisions.length) filter['current.division'] = { $in: divisions };
  const students = await Student.find(filter).select('current').lean();

  const exceptionById = new Map(exceptions.map((e) => [e.studentId, e.result]));
  const unknown = [...exceptionById.keys()].filter((id) => !students.some((s) => String(s._id) === id));
  if (unknown.length) throw badRequest('Some selected students are not in this class for that year', 'STUDENT_NOT_IN_CLASS');

  const summary = { total: students.length, promoted: 0, detained: 0, left: 0, passedOut: 0, nextClass: nextClass ? { id: nextClass._id, name: nextClass.name } : null };
  const now = new Date();
  const ops = students.map((s) => {
    const result = exceptionById.get(String(s._id)) ?? 'promoted';
    const history = { ...s.current, result };
    const base = { filter: { _id: s._id, 'current.academicYearId': fromYear._id } }; // skip if moved meanwhile

    if (result === 'left') {
      summary.left += 1;
      return { updateOne: { ...base, update: { $push: { history }, $set: { status: 'left', leftAt: now, updatedBy: ctx.actor.id }, $unset: { current: 1 } } } };
    }
    if (result === 'detained') {
      summary.detained += 1;
      const current = { academicYearId: toYear._id, classId: cls._id, division: s.current.division };
      return { updateOne: { ...base, update: { $push: { history }, $set: { current, updatedBy: ctx.actor.id } } } };
    }
    if (!nextClass) {
      summary.passedOut += 1;
      return { updateOne: { ...base, update: { $push: { history }, $set: { status: 'alumni', leftAt: now, updatedBy: ctx.actor.id }, $unset: { current: 1 } } } };
    }
    summary.promoted += 1;
    const division = nextClass.divisions.includes(s.current.division) ? s.current.division : nextClass.divisions[0];
    const current = { academicYearId: toYear._id, classId: nextClass._id, division };
    return { updateOne: { ...base, update: { $push: { history }, $set: { current, updatedBy: ctx.actor.id } } } };
  });

  if (dryRun || !ops.length) return { ...summary, dryRun };

  await inTransaction(async (session) => {
    await Student.bulkWrite(ops, { session, ordered: true });
  });
  await audit(ctx, {
    action: 'student.promote',
    entity: 'SchoolClass',
    entityId: cls._id,
    meta: { from: fromYear.label, to: toYear.label, ...summary, nextClass: nextClass?.name ?? null },
  });
  return { ...summary, dryRun: false };
}
