import 'dotenv/config';
import { z } from 'zod';

// All environment variables are validated once at startup.
// If anything is missing or wrong, the app stops with a clear message.
const optional = z
  .string()
  .optional()
  .transform((v) => (v ? v.trim() : undefined));

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(5000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

    MONGODB_URI: z.string({ error: 'is required (see .env.example)' }).min(1, 'is required'),
    // Needed in production (shared rate limits, cache and background jobs). Optional in development.
    REDIS_URL: optional.refine((v) => !v || /^rediss?:\/\/\S+$/.test(v), 'must be a URL like redis://host:6379 or rediss://user:password@host:6379 (not a redis-cli command)'),

    // Public URL of the website (website and alumni links in emails, sitemap) and of this API (file links)
    APP_URL: z.url().default('http://localhost:5173'),
    API_URL: optional,
    // The lakshaya-school portals app: parent, staff, password-reset and document-check links. Defaults to APP_URL.
    PORTAL_URL: z.url().optional(),

    // Comma separated list of frontend URLs allowed to call the API
    CLIENT_URLS: z
      .string()
      .default('http://localhost:5173')
      .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),
    TRUST_PROXY: z.coerce.number().int().min(0).default(0), // 1 when behind Nginx / load balancer

    JWT_ACCESS_SECRET: z
      .string({ error: 'is required (see .env.example)' })
      .min(32, 'must be at least 32 characters'),
    JWT_ACCESS_TTL: z.string().default('15m'),
    REFRESH_TTL_HOURS_STAFF: z.coerce.number().positive().default(12),
    REFRESH_TTL_HOURS_USER: z.coerce.number().positive().default(24 * 7), // students / alumni

    LOGIN_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
    LOGIN_LOCK_MINUTES: z.coerce.number().int().positive().default(15),

    // File storage: "local" (a folder on this server) or "s3" (AWS S3 / Cloudflare R2 / MinIO)
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    STORAGE_LOCAL_DIR: z.string().default('.data/storage'),
    S3_BUCKET: optional,
    S3_REGION: z.string().default('auto'),
    S3_ENDPOINT: optional, // needed for R2 / MinIO
    S3_ACCESS_KEY_ID: optional,
    S3_SECRET_ACCESS_KEY: optional,
    S3_PUBLIC_URL: optional, // CDN / public bucket URL for files under public/

    // Email: with SMTP_USER + SMTP_PASS emails are really sent; without them they are only printed in the console.
    SMTP_USER: optional, // the email address / login, e.g. school@gmail.com
    SMTP_PASS: optional, // Gmail app password, or the SMTP key of Brevo / SES
    SMTP_HOST: z.string().default('smtp.gmail.com'),
    SMTP_PORT: z.coerce.number().int().positive().default(465),
    EMAIL_FROM: optional, // default: SMTP_USER
    EMAIL_WEBHOOK_SECRET: optional, // shared secret for /webhooks/email/*

    // Cloudflare Turnstile captcha for public forms. Leave empty to turn captcha off.
    TURNSTILE_SECRET_KEY: optional,

    BACKUP_RETENTION_DAYS: z.coerce.number().int().positive().default(30),
  })
  .superRefine((e, ctx) => {
    const require = (key, why) => {
      if (!e[key]) ctx.addIssue({ code: 'custom', path: [key], message: `is required ${why}` });
    };
    if (e.NODE_ENV === 'production') {
      require('REDIS_URL', 'in production (background jobs, shared rate limits)');
      require('API_URL', 'in production (used in file links)');
      require('SMTP_USER', 'in production (sending email)');
      require('SMTP_PASS', 'in production (sending email)');
      require('PORTAL_URL', 'in production (links for parents and staff, QR codes on documents)');
      // Browsers send the refresh cookie (Secure) only over https, so every address must use it.
      const httpsOnly = (key, urls) => {
        for (const u of urls) if (u && !u.startsWith('https://')) ctx.addIssue({ code: 'custom', path: [key], message: `must use https:// in production (got ${u})` });
      };
      httpsOnly('APP_URL', [e.APP_URL]);
      httpsOnly('PORTAL_URL', [e.PORTAL_URL]);
      httpsOnly('CLIENT_URLS', e.CLIENT_URLS);
      if (/change-me/i.test(e.JWT_ACCESS_SECRET)) ctx.addIssue({ code: 'custom', path: ['JWT_ACCESS_SECRET'], message: 'is still the example value; generate a new one' });
    }
    if (e.SMTP_USER && !e.SMTP_PASS) require('SMTP_PASS', 'when SMTP_USER is set');
    if (e.SMTP_PASS && !e.SMTP_USER) require('SMTP_USER', 'when SMTP_PASS is set');
    if (e.STORAGE_DRIVER === 's3') {
      for (const key of ['S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY']) require(key, 'when STORAGE_DRIVER=s3');
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const problems = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  console.error(`Invalid environment variables:\n${problems}`);
  process.exit(1);
}

const data = parsed.data;

const env = Object.freeze({
  ...data,
  API_URL: (data.API_URL ?? `http://localhost:${data.PORT}`).replace(/\/$/, ''),
  APP_URL: data.APP_URL.replace(/\/$/, ''),
  PORTAL_URL: (data.PORTAL_URL ?? data.APP_URL).replace(/\/$/, ''),
  EMAIL_FROM: data.EMAIL_FROM ?? data.SMTP_USER ?? 'School <no-reply@example.com>',
  emailEnabled: Boolean(data.SMTP_USER && data.SMTP_PASS),
  isProd: data.NODE_ENV === 'production',
  isTest: data.NODE_ENV === 'test',
});

export default env;
