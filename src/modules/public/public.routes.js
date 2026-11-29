import { Router } from 'express';
import { z } from 'zod';
import validate from '../../core/middlewares/validate.js';
import rateLimit from '../../core/middlewares/rateLimit.js';
import captcha from '../../core/middlewares/captcha.js';
import upload from '../../core/middlewares/upload.js';
import { ok, created } from '../../core/http.js';
import { idParams, slug, dateTime } from '../../core/validators.js';
import { MENU_LOCATIONS, POST_TYPES, EVENT_CATEGORIES, PEOPLE_TYPES } from '../../models/constants.js';
import * as site from './public.service.js';
import * as inquiries from '../inquiries/inquiries.service.js';
import { createInquirySchema, subscribeSchema, unsubscribeParams } from '../inquiries/inquiries.validation.js';
import { applyForJob } from '../careers/careers.service.js';
import { applySchema } from '../careers/careers.validation.js';
import { verifyByToken, verifyByReference } from '../verification/verification.service.js';

/**
 * /api/v1/public: the school website. No login.
 * GET responses may be cached by browsers and the CDN for a minute.
 */
const router = Router();

const publicCache = (_req, res, next) => {
  res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  next();
};
const noStore = (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
};
// Forms: 5 per 10 minutes per IP (plus captcha when configured)
const formLimit = (name, points = 5) => rateLimit({ name: `form-${name}`, points, duration: 10 * 60 });
const ctx = (req) => ({ ip: req.ip, userAgent: req.get('user-agent') });

const year = z.coerce.number().int().min(1950).max(2100).optional();
const pageQuery = { page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(50).default(12) };

const q = {
  posts: z.object({ type: z.enum(POST_TYPES), year, category: z.string().trim().max(60).optional(), ...pageQuery }).strict(),
  events: z
    .object({ from: dateTime.optional(), to: dateTime.optional(), category: z.enum(EVENT_CATEGORIES).optional() })
    .strict()
    .transform(({ from, to, category }) => {
      const now = new Date();
      const start = from ?? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      const end = to ?? new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
      return { from: start, to: end, category };
    })
    .refine((r) => r.to > r.from && r.to - r.from <= 370 * 86400000, 'Choose a range of up to one year'),
  albums: z.object({ year, ...pageQuery }).strict(),
  people: z.object({ type: z.enum(PEOPLE_TYPES).optional() }).strict(),
};

// ── Read ──
router.get('/settings', publicCache, async (_req, res) => ok(res, await site.settings()));
router.get('/menus/:location', publicCache, validate({ params: z.object({ location: z.enum(MENU_LOCATIONS) }) }), async (req, res) =>
  ok(res, await site.menu(req.valid.params.location)),
);
router.get('/home', publicCache, async (_req, res) => ok(res, await site.home()));
router.get('/pages/:slug', publicCache, validate({ params: z.object({ slug }) }), async (req, res) => ok(res, await site.page(req.valid.params.slug)));
router.get('/posts', publicCache, validate({ query: q.posts }), async (req, res) => {
  const { items, meta } = await site.posts(req.valid.query);
  return ok(res, items, { meta });
});
router.get('/posts/:type/:slug', publicCache, validate({ params: z.object({ type: z.enum(POST_TYPES), slug }) }), async (req, res) =>
  ok(res, await site.post(req.valid.params.type, req.valid.params.slug)),
);
router.get('/events', publicCache, validate({ query: q.events }), async (req, res) => ok(res, await site.events(req.valid.query)));
router.get('/albums', publicCache, validate({ query: q.albums }), async (req, res) => {
  const { items, meta } = await site.albums(req.valid.query);
  return ok(res, items, { meta });
});
router.get('/albums/:slug', publicCache, validate({ params: z.object({ slug }) }), async (req, res) => ok(res, await site.album(req.valid.params.slug)));
router.get('/videos', publicCache, async (_req, res) => ok(res, await site.videos()));
router.get('/people', publicCache, validate({ query: q.people }), async (req, res) => ok(res, await site.people(req.valid.query.type)));
router.get('/disclosures', publicCache, async (_req, res) => ok(res, await site.disclosures()));
router.get('/jobs', publicCache, async (_req, res) => ok(res, await site.jobs()));
router.get('/jobs/:id', publicCache, validate({ params: idParams }), async (req, res) => ok(res, await site.job(req.valid.params.id)));
router.get('/alumni-stories', publicCache, async (_req, res) => ok(res, await site.alumniStories()));
router.get('/redirects', publicCache, async (_req, res) => ok(res, await site.redirects()));
router.get('/sitemap', publicCache, async (_req, res) => ok(res, await site.sitemap()));

// ── Forms ──
router.post('/inquiries', noStore, formLimit('inquiry'), captcha(), validate({ body: createInquirySchema }), async (req, res) =>
  created(res, await inquiries.submitInquiry(req.valid.body, ctx(req))),
);
router.post('/subscribe', noStore, formLimit('subscribe'), captcha(), validate({ body: subscribeSchema }), async (req, res) =>
  ok(res, await inquiries.subscribe(req.valid.body)),
);
// GET = link clicked in the email, POST = one-click unsubscribe by the mail app (RFC 8058)
const unsubscribe = async (req, res) => ok(res, await inquiries.unsubscribe(req.valid.params.token));
router.get('/unsubscribe/:token', noStore, formLimit('unsubscribe', 30), validate({ params: unsubscribeParams }), unsubscribe);
router.post('/unsubscribe/:token', noStore, formLimit('unsubscribe', 30), validate({ params: unsubscribeParams }), unsubscribe);
router.post(
  '/jobs/:id/apply',
  noStore,
  formLimit('job-apply', 3),
  upload('resume', { field: 'resume', required: true }),
  captcha(),
  validate({ params: idParams, body: applySchema }),
  async (req, res) => created(res, await applyForJob(req.valid.params.id, req.valid.body, req.file, ctx(req))),
);

// ── Check a result card / leaving certificate (QR code or reference number + date of birth) ──
const verifyLimit = rateLimit({ name: 'verify-document', points: 20, duration: 15 * 60 });
router.get('/verify/:token', noStore, verifyLimit, validate({ params: z.object({ token: z.string().min(10).max(100) }) }), async (req, res) =>
  ok(res, await verifyByToken(req.valid.params.token)),
);
router.post(
  '/verify',
  noStore,
  verifyLimit,
  captcha(),
  validate({ body: z.object({ refNo: z.string().trim().min(5).max(40), dob: z.iso.date('Use the format YYYY-MM-DD') }).strict() }),
  async (req, res) => ok(res, await verifyByReference(req.valid.body)),
);

export default router;
