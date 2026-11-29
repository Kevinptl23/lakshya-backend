import { z } from 'zod';
import { isValidPermission } from '../../core/permissions.js';
import { nonEmpty } from '../../core/validators.js';

const permissions = z
  .array(z.string().trim().refine(isValidPermission, { message: 'Unknown permission' }))
  .min(1, 'Select at least one permission')
  .transform((list) => [...new Set(list)]);

const label = z.string().trim().min(2, 'Name is too short').max(60);
const description = z.string().trim().max(300);

export const createRoleSchema = z
  .object({
    name: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z][a-z0-9_]{2,40}$/, 'Use 3-40 lowercase letters, numbers or _ (e.g. accounts_staff)'),
    label,
    description: description.optional(),
    permissions,
  })
  .strict();

// The role key (`name`) cannot be changed after creation.
export const updateRoleSchema = nonEmpty(
  z.object({ label: label.optional(), description: description.optional(), permissions: permissions.optional() }).strict(),
);
