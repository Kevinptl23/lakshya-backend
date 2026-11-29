import { Router } from 'express';
import authRoutes from '../modules/auth/auth.routes.js';
import roleRoutes from '../modules/roles/role.routes.js';
import { staffRouter, profileRouter } from '../modules/staff/staff.routes.js';
import { academicYearRouter, classRouter } from '../modules/academics/academics.routes.js';
import { uploadRouter, mediaRouter, albumRouter, videoRouter } from '../modules/media/media.routes.js';
import { settingsRouter, pageRouter, menuRouter, bannerRouter, redirectRouter } from '../modules/cms/cms.routes.js';
import { postRouter, eventRouter, peopleRouter, disclosureRouter } from '../modules/content/content.routes.js';
import { jobRouter, applicationRouter } from '../modules/careers/careers.routes.js';
import { inquiryRouter, subscriberRouter } from '../modules/inquiries/inquiries.routes.js';
import { studentRouter, importJobRouter } from '../modules/students/students.routes.js';
import { examRouter, resultRouter } from '../modules/results/results.routes.js';
import { certificateRouter } from '../modules/certificates/certificates.routes.js';
import studentPortalRoutes from '../modules/portal/student.routes.js';
import { templateRouter, campaignRouter, emailLogRouter, suppressionRouter, webhookRouter } from '../modules/communication/communication.routes.js';
import * as appointments from '../modules/appointments/appointments.routes.js';
import * as alumni from '../modules/alumni/alumni.routes.js';
import { dashboardRouter, reportRouter, auditRouter, loginLogRouter, systemRouter } from '../modules/reports/reports.routes.js';
import publicRoutes from '../modules/public/public.routes.js';

// All API routes live under /api/v1. Add each new module here.
const router = Router();

router.use('/auth', authRoutes);
router.use('/public/appointments', appointments.publicRouter);
router.use('/public', publicRoutes);
router.use('/student/appointments', appointments.studentRouter);
router.use('/student', studentPortalRoutes);
router.use('/alumni', alumni.portalRouter);
router.use('/webhooks/email', webhookRouter);

// ── Admin panel: accounts and school setup ──
router.use('/admin/me', profileRouter);
router.use('/admin/staff', staffRouter);
router.use('/admin/roles', roleRoutes);
router.use('/admin/academic-years', academicYearRouter);
router.use('/admin/classes', classRouter);

// ── Admin panel: website content ──
router.use('/admin/settings', settingsRouter);
router.use('/admin/uploads', uploadRouter);
router.use('/admin/media', mediaRouter);
router.use('/admin/albums', albumRouter);
router.use('/admin/videos', videoRouter);
router.use('/admin/pages', pageRouter);
router.use('/admin/menus', menuRouter);
router.use('/admin/banners', bannerRouter);
router.use('/admin/redirects', redirectRouter);
router.use('/admin/posts', postRouter);
router.use('/admin/events', eventRouter);
router.use('/admin/people', peopleRouter);
router.use('/admin/disclosures', disclosureRouter);
router.use('/admin/jobs', jobRouter);
router.use('/admin/job-applications', applicationRouter);
router.use('/admin/inquiries', inquiryRouter);
router.use('/admin/subscribers', subscriberRouter);

// ── Admin panel: students and results ──
router.use('/admin/students', studentRouter);
router.use('/admin/import-jobs', importJobRouter);
router.use('/admin/exams', examRouter);
router.use('/admin/results', resultRouter);
router.use('/admin/certificates', certificateRouter);

// ── Admin panel: email ──
router.use('/admin/email-templates', templateRouter);
router.use('/admin/campaigns', campaignRouter);
router.use('/admin/email-logs', emailLogRouter);
router.use('/admin/suppressions', suppressionRouter);

// ── Admin panel: appointments ──
router.use('/admin/appointment-hosts', appointments.hostRouter);
router.use('/admin/appointment-blocks', appointments.blockRouter);
router.use('/admin/appointments', appointments.adminRouter);

// ── Admin panel: alumni ──
router.use('/admin/alumni', alumni.adminRouter);
router.use('/admin/alumni-events', alumni.eventRouter);
router.use('/admin/alumni-stories', alumni.storyRouter);

// ── Admin panel: dashboard, reports, logs, system ──
router.use('/admin/dashboard', dashboardRouter);
router.use('/admin/reports', reportRouter);
router.use('/admin/audit-logs', auditRouter);
router.use('/admin/login-logs', loginLogRouter);
router.use('/admin/system', systemRouter);

export default router;
