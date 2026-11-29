import { z } from 'zod';
import { STAFF_STATUS } from '../../models/constants.js';
import {
  objectId,
  email,
  password,
  phone,
  personName,
  paginationQuery,
  queryBoolean,
  nonEmpty,
} from '../../core/validators.js';

export const listStaffQuery = paginationQuery
  .extend({
    q: z.string().trim().max(100).optional(), // search name or email
    status: z.enum(STAFF_STATUS).optional(),
    roleId: objectId.optional(),
    deleted: queryBoolean.optional(), // true = show deleted accounts
    sort: z.enum(['name', '-name', 'createdAt', '-createdAt', 'lastLoginAt', '-lastLoginAt']).default('-createdAt'),
  })
  .strict();

export const createStaffSchema = z
  .object({
    name: personName,
    email,
    phone: phone.optional(),
    roleId: objectId,
    password,
  })
  .strict();

export const updateStaffSchema = nonEmpty(
  z
    .object({
      name: personName.optional(),
      phone: phone.nullable().optional(), // null clears it
      roleId: objectId.optional(),
      status: z.enum(STAFF_STATUS).optional(),
    })
    .strict(),
);

export const resetPasswordSchema = z.object({ password }).strict();

// ── Logged-in staff editing their own account ──
export const updateProfileSchema = nonEmpty(
  z.object({ name: personName.optional(), phone: phone.nullable().optional() }).strict(),
);

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required').max(200),
    newPassword: password,
  })
  .strict()
  .refine((d) => d.currentPassword !== d.newPassword, {
    message: 'New password must be different from the current one',
    path: ['newPassword'],
  });

// Turning 2FA on/off needs the current password, so a borrowed session cannot change it.
export const twoFactorSchema = z
  .object({ enabled: z.boolean(), currentPassword: z.string().min(1, 'Current password is required').max(200) })
  .strict();
