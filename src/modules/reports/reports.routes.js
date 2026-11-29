import { Router } from 'express';
import { z } from 'zod';
import authenticate from '../../core/middlewares/authenticate.js';
import authorize from '../../core/middlewares/authorize.js';
import validate from '../../core/middlewares/validate.js';
import { actionContext } from '../../core/audit.js';
import { ok } from '../../core/http.js';
import { PERMISSIONS as P } from '../../core/permissions.js';
import { objectId, dateTime, idParams, paginationQuery, queryBoolean } from '../../core/validators.js';
import { PRINCIPAL_TYPES } from '../../models/constants.js';
import { buildWorkbook, safeCell, sendExcel } from '../../lib/excel.js';
import { queueStats } from '../../lib/queue.js';
import * as reports from './reports.service.js';
import * as backups from '../system/backup.service.js';

const staff = authenticate('staff');
const paged = (fn) => async (req, res) => {
  const { items, meta } = await fn(req.valid.query);
  return ok(res, items, { meta });
};

// ── /admin/dashboard ──
export const dashboardRouter = Router().use(staff, authorize(P.DASHBOARD_VIEW));
dashboardRouter.get('/', async (_req, res) => ok(res, await reports.dashboard()));

// ── /admin/reports ──
const reportQuery = z
  .object({
    from: dateTime.optional(),
    to: dateTime.optional(),
    academicYearId: objectId.optional(),
    examId: objectId.optional(),
    format: z.enum(['json', 'xlsx']).default('json'),
  })
  .strict();

export const reportRouter = Router().use(staff, authorize(P.REPORTS_VIEW));
reportRouter.get('/', (_req, res) => ok(res, reports.reportNames));
reportRouter.get('/:name', validate({ params: z.object({ name: z.string().max(50) }), query: reportQuery }), async (req, res) => {
  const { format, ...query } = req.valid.query;
  const report = await reports.runReport(req.valid.params.name, query);
  if (format === 'json') return ok(res, report);
  const workbook = await buildWorkbook([
    { name: report.title, columns: report.columns.map((header, i) => ({ header, key: `c${i}`, width: 22 })), rows: report.rows.map((r) => Object.fromEntries(r.map((v, i) => [`c${i}`, safeCell(v)]))) },
  ]);
  return sendExcel(res, workbook, `report-${report.name}`);
});

// ── /admin/audit-logs and /admin/login-logs ──
export const auditRouter = Router().use(staff, authorize(P.AUDIT_VIEW));
auditRouter.get(
  '/',
  validate({
    query: paginationQuery
      .extend({ actorId: objectId.optional(), entity: z.string().max(50).optional(), entityId: objectId.optional(), action: z.string().max(80).optional(), from: dateTime.optional(), to: dateTime.optional() })
      .strict(),
  }),
  paged(reports.auditLogs),
);

export const loginLogRouter = Router().use(staff, authorize(P.AUDIT_VIEW));
loginLogRouter.get(
  '/',
  validate({
    query: paginationQuery
      .extend({ principalType: z.enum(PRINCIPAL_TYPES).optional(), success: queryBoolean.optional(), identifier: z.string().trim().max(254).optional(), from: dateTime.optional(), to: dateTime.optional() })
      .strict(),
  }),
  paged(reports.loginLogs),
);

// ── /admin/system (backups, background jobs) ──
export const systemRouter = Router().use(staff, authorize(P.SYSTEM_BACKUP));
systemRouter.post('/backup', async (req, res) => res.status(202).json({ success: true, data: await backups.startBackup(actionContext(req)) }));
systemRouter.get('/backups', async (_req, res) => ok(res, await backups.listBackups()));
systemRouter.get('/backups/:id/download', validate({ params: idParams }), async (req, res) => ok(res, await backups.backupDownload(req.valid.params.id, actionContext(req))));
systemRouter.get('/queues', async (_req, res) => ok(res, await queueStats()));
