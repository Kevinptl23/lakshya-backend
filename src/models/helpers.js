import mongoose from 'mongoose';
import softDeletePlugin from './plugins/softDelete.js';
import auditFieldsPlugin from './plugins/auditFields.js';

export const { ObjectId, Mixed } = mongoose.Schema.Types;

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

const hideInternals = (_doc, ret) => {
  delete ret.__v;
  return ret;
};

/**
 * Build a schema with project-wide defaults.
 * @param {object} definition  mongoose schema definition
 * @param {object} opts
 * @param {string} opts.collection  explicit collection name (see docs/02-DATA-MODEL.md)
 * @param {boolean} [opts.softDelete=false]  add deletedAt + auto filtering
 * @param {boolean} [opts.audit=false]       add createdBy / updatedBy
 * @param {boolean|object} [opts.timestamps=true]
 */
export function createSchema(
  definition,
  { collection, softDelete = false, audit = false, timestamps = true, ...options } = {},
) {
  const schema = new mongoose.Schema(definition, {
    collection,
    timestamps,
    toJSON: { transform: hideInternals },
    toObject: { transform: hideInternals },
    ...options,
  });
  if (audit) schema.plugin(auditFieldsPlugin);
  if (softDelete) schema.plugin(softDeletePlugin);
  return schema;
}

/** Sub-document schema without its own _id (embedded value objects). */
export const subSchema = (definition, options = {}) =>
  new mongoose.Schema(definition, { _id: false, ...options });

/** Avoid OverwriteModelError on hot reload / tests. */
export const createModel = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);
