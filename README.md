# Lakshya School — Backend API

Node.js 20+ · Express 5 · MongoDB (Mongoose) · optional Redis (BullMQ)

One API for the public website, the admin panel, the student/parent portal, the alumni portal,
email and appointments. All routes are under `/api/v1`.

## Quick start

```bash
npm install
# copy .env.example to .env, then set MONGODB_URI (a replica set, e.g. MongoDB Atlas) and JWT_ACCESS_SECRET
npm run dev
```

Without SMTP settings, emails are printed to the console. With local storage, files are saved in
`.data/storage`. Without Redis, background jobs run inside the API process.

The helper scripts (creating the first Super Admin, indexes, backup restore) are not part of this
repository. Ask the project owner to run them against your database.

## For frontend developers

Ask the backend owner for these files (`docs/` and `postman/` are kept out of git):

- `docs/FRONTEND-HANDOFF.md`: how to run everything locally, what is done, what the frontends still need.
- `docs/API-REFERENCE.md`: every endpoint with who may call it (login + permission) and its exact fields.
- `postman/Lakshya-API.postman_collection.json`: the same endpoints in Postman; run a login request once and the token is reused.

Both reference files are generated from the code with `npm run docs:api`.

## How it fits together

| Part | Where | What it does |
| --- | --- | --- |
| API process | `src/server.js` → `src/app.js` | HTTP only: validate, check permissions, read/write, queue jobs |
| Worker process | `src/worker.js` | Runs background jobs from Redis (production) |
| Routes | `src/routes/index.js` | Every module's router, grouped by audience |
| Modules | `src/modules/<feature>/` | `*.validation.js` (zod) → `*.routes.js` → `*.service.js` (all business logic) |
| Core | `src/core/` | errors, auth/permission middleware, validation, rate limits, cache, audit log, CRUD helper |
| Adapters | `src/lib/` | storage (local/S3), mailer, queue, PDF, Excel, calendar files, signing |
| Jobs | `src/jobs/index.js` | The list of every background job |

### Audiences

| Prefix | Who | Login |
| --- | --- | --- |
| `/public/*` | website visitors | none (rate limits + captcha on forms) |
| `/auth/*` | everyone logging in | issues tokens |
| `/admin/*` | school staff | staff token + permission (e.g. `results:publish`) |
| `/student/*` | student / parent | student token, own data only |
| `/alumni/*` | approved alumni | alumni token |
| `/webhooks/email/*` | email provider | HMAC signature |

### Background jobs

Emails, PDFs, Excel imports, campaigns, reminders and backups never run inside a request.
`enqueue('email.send', data)` puts them on the queue:

- **With `REDIS_URL`** (required in production): BullMQ; run `npm run worker` next to the API.
  Jobs survive restarts and retry. Backups run nightly at 01:30, cleanup at 03:15.
- **Without Redis** (development, tests): jobs run in the API process right after the request.

## Adding a feature

1. `src/modules/<name>/<name>.validation.js` — zod schemas, `.strict()` (unknown fields are refused).
2. `<name>.service.js` — the logic. Throw `notFound()`, `conflict()`… from `core/errors.js`.
   Call `audit(ctx, …)` on every admin change.
3. `<name>.routes.js` — `authenticate('staff')`, `authorize(PERMISSIONS.X)`, `validate({...})`, then the service.
   Simple content can use `createCrud` + `mountCrud` from `core/crud.js`.
4. Mount the router in `src/routes/index.js`; add a permission to `core/permissions.js` if needed.

## Security built in

- Passwords: argon2id. Refresh tokens, reset links and login codes are stored only as hashes.
- Access tokens last 15 minutes; logging out, a password reset or disabling an account ends access within 30 seconds.
- Login lockout after repeated failures; rate limits on logins, codes and public forms; optional Cloudflare Turnstile captcha.
- Every input is validated; MongoDB operator injection is blocked; rich text and email HTML are cleaned.
- Uploads: type detected from the file bytes, size limits, photo metadata (GPS location) removed.
- Private files (results, certificates, CVs, student photos, backups) are only reachable through 5-minute signed links, and downloads are logged.
- No double booking (unique database index), no overbooked events, gap-free certificate serial numbers (transactions).
- Audit log of every admin change; login log of every attempt.
- Unknown accounts get the same answers as real ones (no account discovery through login, reset or registration).

## Production checklist

- [ ] `NODE_ENV=production`, a fresh random `JWT_ACCESS_SECRET`, `TRUST_PROXY=1` behind Nginx
- [ ] MongoDB Atlas (or another replica set); create/update the indexes after each deploy
- [ ] Redis, and `npm run worker` running next to the API
- [ ] `SMTP_USER` + `SMTP_PASS` (and `SMTP_HOST` if not Gmail); SPF, DKIM and DMARC set for the school domain; `EMAIL_WEBHOOK_SECRET` for bounces
- [ ] `API_URL` and `APP_URL` set to the real HTTPS addresses; `CLIENT_URLS` = the website and admin panel only
- [ ] Storage: `STORAGE_DRIVER=s3` (public/ readable, private/ not), or back up `STORAGE_LOCAL_DIR`
- [ ] `TURNSTILE_SECRET_KEY` for public forms
- [ ] Test a backup restore on a staging database once
- [ ] Change the seeded Super Admin password and turn on 2FA (`POST /admin/me/two-factor`)

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` / `npm start` | API with your own `.env` |
| `npm run worker` | background jobs (needs Redis) |
