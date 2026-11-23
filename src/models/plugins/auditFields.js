import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

/** Adds createdBy / updatedBy (staff user who made the change). Set them in services. */
export default function auditFieldsPlugin(schema) {
  schema.add({
    createdBy: { type: ObjectId, ref: 'StaffUser' },
    updatedBy: { type: ObjectId, ref: 'StaffUser' },
  });
}
