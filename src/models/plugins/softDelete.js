/**
 * Soft delete plugin.
 * - Adds `deletedAt` (null = active).
 * - Queries automatically exclude deleted docs unless:
 *     Model.find(...).setOptions({ withDeleted: true })
 *   or the filter explicitly mentions `deletedAt`.
 * - Adds doc.softDelete(actorId) / doc.restore().
 */
const QUERY_HOOKS = [
  'find',
  'findOne',
  'findOneAndUpdate',
  'countDocuments',
  'updateOne',
  'updateMany',
];

export default function softDeletePlugin(schema) {
  schema.add({ deletedAt: { type: Date, default: null } });

  schema.pre(QUERY_HOOKS, function excludeDeleted() {
    if (this.getOptions().withDeleted) return;
    if (Object.hasOwn(this.getFilter(), 'deletedAt')) return;
    this.where({ deletedAt: null });
  });

  schema.pre('aggregate', function excludeDeletedAggregate() {
    if (this.options?.withDeleted) return;
    this.pipeline().unshift({ $match: { deletedAt: null } });
  });

  schema.methods.softDelete = function softDelete(actorId) {
    this.deletedAt = new Date();
    if (actorId && this.schema.path('updatedBy')) this.updatedBy = actorId;
    return this.save();
  };

  schema.methods.restore = function restore(actorId) {
    this.deletedAt = null;
    if (actorId && this.schema.path('updatedBy')) this.updatedBy = actorId;
    return this.save();
  };
}
