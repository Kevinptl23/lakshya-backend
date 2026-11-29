import { Router } from 'express';
import authenticate from '../../core/middlewares/authenticate.js';
import authorize from '../../core/middlewares/authorize.js';
import validate from '../../core/middlewares/validate.js';
import { PERMISSIONS } from '../../core/permissions.js';
import { idParams } from '../../core/validators.js';
import {
  createAcademicYearSchema,
  updateAcademicYearSchema,
  listClassesQuery,
  createClassSchema,
  updateClassSchema,
  reorderClassesSchema,
} from './academics.validation.js';
import * as c from './academics.controller.js';

// Reading is open to every logged-in staff member (needed for dropdowns everywhere).
// Changing anything needs academics:manage.
const canManage = authorize(PERMISSIONS.ACADEMICS_MANAGE);

// ── /api/v1/admin/academic-years ──
export const academicYearRouter = Router();
academicYearRouter.use(authenticate('staff'));

academicYearRouter.get('/', c.listYears);
academicYearRouter.get('/current', c.currentYear);
academicYearRouter.get('/:id', validate({ params: idParams }), c.getYear);
academicYearRouter.post('/', canManage, validate({ body: createAcademicYearSchema }), c.createYear);
academicYearRouter.patch('/:id', canManage, validate({ params: idParams, body: updateAcademicYearSchema }), c.updateYear);
academicYearRouter.post('/:id/set-current', canManage, validate({ params: idParams }), c.setCurrentYear);
academicYearRouter.delete('/:id', canManage, validate({ params: idParams }), c.deleteYear);

// ── /api/v1/admin/classes ──
export const classRouter = Router();
classRouter.use(authenticate('staff'));

classRouter.get('/', validate({ query: listClassesQuery }), c.listClasses);
classRouter.put('/order', canManage, validate({ body: reorderClassesSchema }), c.reorderClasses);
classRouter.get('/:id', validate({ params: idParams }), c.getClass);
classRouter.post('/', canManage, validate({ body: createClassSchema }), c.createClass);
classRouter.patch('/:id', canManage, validate({ params: idParams, body: updateClassSchema }), c.updateClass);
classRouter.delete('/:id', canManage, validate({ params: idParams }), c.deleteClass);
