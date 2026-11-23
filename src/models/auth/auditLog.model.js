import { createSchema, createModel, ObjectId, Mixed } from '../helpers.js';
import { PRINCIPAL_TYPES } from '../constants.js';

const auditLogSchema = createSchema(
  {
    actorId: { type: ObjectId },
    actorType: { type: String, enum: [...PRINCIPAL_TYPES, 'system'], required: true },
    action: { type: String, required: true }, // e.g. result.publish
    entity: { type: String, required: true }, // e.g. Result
    entityId: { type: ObjectId },
    diff: { before: { type: Mixed }, after: { type: Mixed } }, // sensitive fields stripped by service
    meta: { type: Mixed },
    ip: { type: String },
    requestId: { type: String },
  },
  { collection: 'audit_logs', timestamps: { createdAt: true, updatedAt: false } },
);

auditLogSchema.index({ entity: 1, entityId: 1, createdAt: -1 });
auditLogSchema.index({ actorId: 1, createdAt: -1 });
auditLogSchema.index({ createdAt: -1 });

const AuditLog = createModel('AuditLog', auditLogSchema);
export default AuditLog;
