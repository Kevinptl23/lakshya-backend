import { Router } from 'express';
import authenticate from '../../core/middlewares/authenticate.js';
import authorize from '../../core/middlewares/authorize.js';
import validate from '../../core/middlewares/validate.js';
import rateLimit from '../../core/middlewares/rateLimit.js';
import { mountCrud, crudController } from '../../core/crud.js';
import { actionContext } from '../../core/audit.js';
import { ok, created } from '../../core/http.js';
import { PERMISSIONS as P } from '../../core/permissions.js';
import { idParams } from '../../core/validators.js';
import { sendExcel } from '../../lib/excel.js';
import * as v from './appointments.validation.js';
import * as appts from './appointments.service.js';

const id = (req) => req.valid.params.id;
const staffOnly = [authenticate('staff'), authorize(P.APPOINTMENTS_MANAGE)];

// ── /admin/appointment-hosts ──
export const hostRouter = Router().use(...staffOnly);
hostRouter.get('/:id/slots', validate({ params: idParams, query: v.slotsQuery }), async (req, res) =>
  ok(res, await appts.slotsFor(id(req), req.valid.query.date, { staffBooking: true })),
);
mountCrud(hostRouter, crudController(appts.hosts, { listQuery: () => ({ sort: { order: 1, name: 1 } }) }), {
  validate,
  idParams,
  createSchema: v.createHostSchema,
  updateSchema: v.updateHostSchema,
});

// ── /admin/appointment-blocks (holidays, leave) ──
const blockController = {
  ...crudController(appts.blocks),
  async list(req, res) {
    const { items, meta } = await appts.listBlocks(req.valid.query);
    return ok(res, items, { meta });
  },
};
export const blockRouter = mountCrud(Router().use(...staffOnly), blockController, {
  validate,
  idParams,
  listQuery: v.listBlocksQuery,
  createSchema: v.createBlockSchema,
  updateSchema: v.updateBlockSchema,
});

// ── /admin/appointments ──
export const adminRouter = Router().use(...staffOnly);
adminRouter.get('/', validate({ query: v.listAppointmentsQuery }), async (req, res) => {
  const { items, meta } = await appts.listAppointments(req.valid.query);
  return ok(res, items, { meta });
});
adminRouter.get('/calendar', validate({ query: v.calendarQuery }), async (req, res) => ok(res, await appts.calendar(req.valid.query)));
adminRouter.get('/export', validate({ query: v.exportQuery }), async (req, res) => sendExcel(res, await appts.exportAppointments(req.valid.query), 'appointments'));
adminRouter.post('/', validate({ body: v.adminBookingSchema }), async (req, res) => created(res, await appts.bookAsStaff(req.valid.body, actionContext(req))));
adminRouter.get('/:id', validate({ params: idParams }), async (req, res) => ok(res, await appts.getAppointment(id(req))));
adminRouter.patch('/:id', validate({ params: idParams, body: v.updateAppointmentSchema }), async (req, res) =>
  ok(res, await appts.updateNotes(id(req), req.valid.body, actionContext(req))),
);
const action = (fn, body = v.noteSchema) => [
  validate({ params: idParams, body }),
  async (req, res) => ok(res, await fn(id(req), req.valid.body, actionContext(req))),
];
adminRouter.post('/:id/approve', ...action(appts.approve));
adminRouter.post('/:id/reject', ...action(appts.reject, v.reasonSchema));
adminRouter.post('/:id/propose', ...action(appts.propose, v.newTimeSchema));
adminRouter.post('/:id/reschedule', ...action(appts.reschedule, v.newTimeSchema));
adminRouter.post('/:id/cancel', ...action(appts.cancelByStaff, v.reasonSchema));
adminRouter.post('/:id/complete', ...action(appts.complete));
adminRouter.post('/:id/no-show', ...action(appts.noShow));

// ── /student/appointments (own appointments only) ──
export const studentRouter = Router().use(authenticate('student'));
const sid = (req) => req.auth.id;
studentRouter.get('/', async (req, res) => ok(res, await appts.studentAppointments(sid(req))));
studentRouter.get('/hosts', async (_req, res) => ok(res, await appts.bookableHosts('student')));
studentRouter.get('/hosts/:id/slots', validate({ params: idParams, query: v.slotsQuery }), async (req, res) =>
  ok(res, await appts.slotsFor(id(req), req.valid.query.date, { bookerType: 'student' })),
);
studentRouter.post('/', validate({ body: v.studentBookingSchema }), async (req, res) =>
  created(res, await appts.bookAsStudent(sid(req), req.valid.body, actionContext(req))),
);
studentRouter.post('/:id/cancel', validate({ params: idParams, body: v.reasonSchema }), async (req, res) =>
  ok(res, await appts.studentCancel(sid(req), id(req), req.valid.body, actionContext(req))),
);
studentRouter.post('/:id/accept-proposal', validate({ params: idParams }), async (req, res) =>
  ok(res, await appts.studentAcceptProposal(sid(req), id(req), actionContext(req))),
);
studentRouter.post('/:id/reschedule-request', validate({ params: idParams, body: v.newTimeSchema }), async (req, res) =>
  ok(res, await appts.studentRescheduleRequest(sid(req), id(req), req.valid.body, actionContext(req))),
);
studentRouter.get('/:id/ics', validate({ params: idParams }), async (req, res) => {
  res.set('Content-Type', 'text/calendar; charset=utf-8');
  res.attachment('appointment.ics');
  return res.send(await appts.studentIcs(sid(req), id(req)));
});

// ── /public/appointments (visitors; booking needs a visitor token from /auth/visitor/otp) ──
export const publicRouter = Router();
publicRouter.get('/hosts', async (_req, res) => ok(res, await appts.bookableHosts('visitor')));
publicRouter.get('/hosts/:id/slots', validate({ params: idParams, query: v.slotsQuery }), async (req, res) =>
  ok(res, await appts.slotsFor(id(req), req.valid.query.date, { bookerType: 'visitor' })),
);
publicRouter.post(
  '/',
  authenticate('visitor'),
  rateLimit({ name: 'visitor-booking', points: 5, duration: 60 * 60, key: (req) => req.auth.id }),
  validate({ body: v.visitorBookingSchema }),
  async (req, res) => created(res, await appts.bookAsVisitor(req.auth.id, req.valid.body)),
);
