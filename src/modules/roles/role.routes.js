import { Router } from 'express';
import authenticate from '../../core/middlewares/authenticate.js';
import authorize from '../../core/middlewares/authorize.js';
import validate from '../../core/middlewares/validate.js';
import { PERMISSIONS } from '../../core/permissions.js';
import { idParams } from '../../core/validators.js';
import { createRoleSchema, updateRoleSchema } from './role.validation.js';
import * as controller from './role.controller.js';

const router = Router();

router.use(authenticate('staff'), authorize(PERMISSIONS.STAFF_MANAGE));

router.get('/permissions', controller.listPermissions);
router.get('/', controller.list);
router.post('/', validate({ body: createRoleSchema }), controller.create);
router.get('/:id', validate({ params: idParams }), controller.get);
router.patch('/:id', validate({ params: idParams, body: updateRoleSchema }), controller.update);
router.delete('/:id', validate({ params: idParams }), controller.remove);

export default router;
