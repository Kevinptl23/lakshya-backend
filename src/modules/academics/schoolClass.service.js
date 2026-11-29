import { SchoolClass, Student, Exam, Result } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';

const CASE_INSENSITIVE = { locale: 'en', strength: 2 };

const toDTO = (c) => ({
  id: c._id,
  name: c.name,
  order: c.order,
  divisions: c.divisions,
  active: c.active,
  createdAt: c.createdAt,
  updatedAt: c.updatedAt,
});

async function findOrFail(id) {
  const cls = await SchoolClass.findById(id);
  if (!cls) throw notFound('Class not found');
  return cls;
}

async function assertUnique({ name, order }, excludeId) {
  const others = { _id: { $ne: excludeId } };
  if (name !== undefined) {
    const sameName = await SchoolClass.findOne({ ...others, name }).collation(CASE_INSENSITIVE).lean();
    if (sameName) throw conflict(`Class "${sameName.name}" already exists`, 'CLASS_EXISTS');
  }
  if (order !== undefined) {
    const sameOrder = await SchoolClass.findOne({ ...others, order }).lean();
    // Order decides the next class during promotion, so it must be unique.
    if (sameOrder) throw conflict(`Position ${order} is already used by "${sameOrder.name}"`, 'ORDER_TAKEN');
  }
}

export async function listClasses({ active } = {}) {
  const filter = active === undefined ? {} : { active };
  const classes = await SchoolClass.find(filter).sort({ order: 1 }).lean();
  return classes.map(toDTO);
}

export async function getClass(id) {
  return toDTO(await findOrFail(id));
}

export async function createClass(data, ctx) {
  await assertUnique(data);
  const cls = await SchoolClass.create({ ...data, createdBy: ctx.actor.id, updatedBy: ctx.actor.id });
  await audit(ctx, { action: 'class.create', entity: 'SchoolClass', entityId: cls._id, after: cls });
  return toDTO(cls);
}

export async function updateClass(id, data, ctx) {
  const cls = await findOrFail(id);
  await assertUnique(data, cls._id);

  // A division that students are in cannot be removed.
  if (data.divisions) {
    const removed = cls.divisions.filter((d) => !data.divisions.includes(d));
    if (removed.length) {
      const inUse = await Student.exists({
        'current.classId': cls._id,
        'current.division': { $in: removed },
      }).setOptions({ withDeleted: true });
      if (inUse) {
        throw conflict(`Division(s) ${removed.join(', ')} still have students. Move them first.`, 'DIVISION_IN_USE');
      }
    }
  }

  const before = cls.toObject();
  cls.set({ ...data, updatedBy: ctx.actor.id });
  await cls.save();
  await audit(ctx, { action: 'class.update', entity: 'SchoolClass', entityId: cls._id, before, after: cls });
  return toDTO(cls);
}

/** Set the order of all classes in one go: ids[0] gets position 1, ids[1] position 2, ... */
export async function reorderClasses(ids, ctx) {
  const total = await SchoolClass.countDocuments();
  const found = await SchoolClass.countDocuments({ _id: { $in: ids } });
  if (found !== ids.length || ids.length !== total) {
    throw badRequest('Send every class exactly once, in the new order', 'INCOMPLETE_ORDER');
  }

  // Move everything out of the way first (order must stay unique at every step).
  await SchoolClass.bulkWrite(ids.map((id, i) => ({ updateOne: { filter: { _id: id }, update: { $set: { order: 1000 + i } } } })));
  await SchoolClass.bulkWrite(
    ids.map((id, i) => ({ updateOne: { filter: { _id: id }, update: { $set: { order: i + 1, updatedBy: ctx.actor.id } } } })),
  );

  await audit(ctx, { action: 'class.reorder', entity: 'SchoolClass', meta: { ids } });
  return listClasses();
}

export async function deleteClass(id, ctx) {
  const cls = await findOrFail(id);
  const all = { withDeleted: true };
  const [students, exams, results] = await Promise.all([
    Student.exists({ $or: [{ 'current.classId': id }, { 'history.classId': id }] }).setOptions(all),
    Exam.exists({ classIds: id }).setOptions(all),
    Result.exists({ classId: id }),
  ]);
  if (students || exams || results) {
    throw conflict('This class is used by students or exams. Mark it inactive instead.', 'CLASS_IN_USE');
  }

  await cls.deleteOne();
  await audit(ctx, { action: 'class.delete', entity: 'SchoolClass', entityId: cls._id, before: cls });
}
