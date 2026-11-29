import { Router } from 'express';
import authenticate from '../../core/middlewares/authenticate.js';
import authorize from '../../core/middlewares/authorize.js';
import validate from '../../core/middlewares/validate.js';
import rateLimit from '../../core/middlewares/rateLimit.js';
import { PERMISSIONS } from '../../core/permissions.js';
import { idParams } from '../../core/validators.js';
import {
  listStaffQuery,
  createStaffSchema,
  updateStaffSchema,
  resetPasswordSchema,
  updateProfileSchema,
  changePasswordSchema,
  twoFactorSchema,
} from './staff.validation.js';
import * as controller from './staff.controller.js';

// ── Admin: manage staff accounts (/api/v1/admin/staff) ──
export const staffRouter = Router();
staffRouter.use(authenticate('staff'), authorize(PERMISSIONS.STAFF_MANAGE));

staffRouter.get('/', validate({ query: listStaffQuery }), controller.list);
staffRouter.post('/', validate({ body: createStaffSchema }), controller.create);
staffRouter.get('/:id', validate({ params: idParams }), controller.get);
staffRouter.patch('/:id', validate({ params: idParams, body: updateStaffSchema }), controller.update);
staffRouter.delete('/:id', validate({ params: idParams }), controller.remove);
staffRouter.post('/:id/restore', validate({ params: idParams }), controller.restore);
staffRouter.post('/:id/unlock', validate({ params: idParams }), controller.unlock);
staffRouter.post(
  '/:id/reset-password',
  validate({ params: idParams, body: resetPasswordSchema }),
  controller.resetPassword,
);

// ── Any logged-in staff: own account (/api/v1/admin/me) ──
export const profileRouter = Router();
profileRouter.use(authenticate('staff'));

profileRouter.patch('/', validate({ body: updateProfileSchema }), controller.updateProfile);
profileRouter.post(
  '/change-password',
  rateLimit({ name: 'change-password', points: 10, duration: 15 * 60, key: (req) => req.auth.id }),
  validate({ body: changePasswordSchema }),
  controller.changePassword,
);
profileRouter.post(
  '/two-factor',
  rateLimit({ name: 'two-factor', points: 10, duration: 15 * 60, key: (req) => req.auth.id }),
  validate({ body: twoFactorSchema }),
  controller.setTwoFactor,
);
