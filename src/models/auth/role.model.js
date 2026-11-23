import { createSchema, createModel } from '../helpers.js';

const roleSchema = createSchema(
  {
    name: { type: String, required: true, unique: true, trim: true, lowercase: true }, // e.g. super_admin
    label: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
    permissions: { type: [String], default: [] }, // 'resource:action' or '*'
    isSystem: { type: Boolean, default: false }, // system roles cannot be deleted
  },
  { collection: 'roles', audit: true },
);

const Role = createModel('Role', roleSchema);
export default Role;
