import { Router } from 'express';
import { z } from 'zod';
import authenticate from '../../core/middlewares/authenticate.js';
import validate from '../../core/middlewares/validate.js';
import rateLimit from '../../core/middlewares/rateLimit.js';
import { ok, created } from '../../core/http.js';
import { actionContext } from '../../core/audit.js';
import { idParams, objectId, email, phone, password } from '../../core/validators.js';
import { GUARDIAN_RELATIONS } from '../../models/constants.js';
import * as portal from './studentPortal.service.js';
import { studentResults, studentResultDownload } from '../results/results.service.js';
import { studentCertificates, studentRequest, studentDownload } from '../certificates/certificates.service.js';
import { studentRequestSchema } from '../certificates/certificates.validation.js';

/**
 * /api/v1/student: the student / parent portal. Every route uses the logged-in
 * student's own id from the token, never an id from the request.
 */
const router = Router();
router.use(authenticate('student'), (_req, res, next) => {
  res.set('Cache-Control', 'private, no-store'); // personal data: never cached
  next();
});

const sid = (req) => req.auth.id;
const ctx = actionContext;

const contactsSchema = z
  .object({
    guardians: z
      .array(z.object({ relation: z.enum(GUARDIAN_RELATIONS), email: email.nullable().optional(), phone: phone.nullable().optional() }).strict())
      .min(1)
      .max(4),
  })
  .strict();
const changePasswordSchema = z
  .object({ currentPassword: z.string().min(1).max(200), newPassword: password })
  .strict()
  .refine((d) => d.currentPassword !== d.newPassword, { message: 'New password must be different', path: ['newPassword'] });

router.get('/profile', async (req, res) => ok(res, await portal.getProfile(ctx(req))));
router.patch('/profile', validate({ body: contactsSchema }), async (req, res) => ok(res, await portal.updateContacts(ctx(req), req.valid.body)));
router.post(
  '/change-password',
  rateLimit({ name: 'student-change-password', points: 10, duration: 15 * 60, key: (req) => req.auth.id }),
  validate({ body: changePasswordSchema }),
  async (req, res) => ok(res, await portal.changePassword(ctx(req), req.valid.body)),
);
router.patch('/preferences', validate({ body: z.object({ announcements: z.boolean() }).strict() }), async (req, res) =>
  ok(res, await portal.setPreferences(ctx(req), req.valid.body)),
);

// ── Results ──
router.get('/results', validate({ query: z.object({ academicYearId: objectId.optional() }).strict() }), async (req, res) =>
  ok(res, await studentResults(sid(req), req.valid.query)),
);
router.get('/results/:id/download', validate({ params: idParams }), async (req, res) =>
  ok(res, await studentResultDownload(sid(req), req.valid.params.id, ctx(req))),
);

// ── Leaving certificate ──
router.get('/certificates', async (req, res) => ok(res, await studentCertificates(sid(req))));
router.post('/certificates/request', validate({ body: studentRequestSchema }), async (req, res) =>
  created(res, await studentRequest(sid(req), req.valid.body, ctx(req))),
);
router.get('/certificates/:id/download', validate({ params: idParams }), async (req, res) =>
  ok(res, await studentDownload(sid(req), req.valid.params.id, ctx(req))),
);

router.get('/downloads', async (req, res) => ok(res, await portal.downloadHistory(ctx(req))));

export default router;
