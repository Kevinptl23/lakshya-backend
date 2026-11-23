# Backend Architecture — School Website, Portals, Email & Appointment System

> Stack: **Node.js 20+ · Express 5 · MongoDB (Mongoose 8) · Redis · BullMQ · S3-compatible storage**
> Style: **Modular monolith** — one codebase, two process types (API + Worker), feature-based modules.

---

## 1. Goals and what drives the design

| Requirement from the note sheet | Architectural consequence |
|---|---|
| Public website with CMS (Part A) — heavy read, SEO | Public read API is cacheable (Redis + HTTP cache + CDN). Writes are rare. |
| Admin / Student / Alumni portals (B1–B3) | 3 kinds of users → one auth core, separate principal types, RBAC for staff. |
| Result day / LC release spikes | PDFs pre-generated in background on publish, not on every download. |
| Email: bulk, templates, delivery log, bounces (B4) | All email goes through a **queue**, never sent inside the HTTP request. |
| Appointments: slots, no double booking, reminders (B5) | DB-level uniqueness on slots + scheduled reminder jobs. |
| Student data, LC, results — sensitive | Private file storage, signed URLs, audit logs, DPDP-Act-friendly data handling. |
| Client owns code & data, no lock-in (Contract §12) | **Single-tenant per school** deployment, open-source dependencies, provider adapters (email / storage / SMS swappable via env). |
| Optional add-ons later (fees, attendance, SMS, app) | New features = new module folder; mobile app reuses the same REST API. |

### Why a modular monolith (not microservices)
- Load profile: a few thousand students, a few thousand alumni, low-thousands of visitors/day. A monolith handles this easily.
- One deploy, one DB, simple transactions (e.g. LC serial numbers, appointment booking).
- Modules have strict boundaries (each owns its models, talks to others via services/events), so any module can later be extracted into a service if ever needed.
- Horizontal scaling still works: the API is **stateless** (JWT + Redis), so we run N API instances behind a load balancer.

---

## 2. High-level system view

```
                        ┌──────────────────────┐
  Visitors / Parents ──▶│  CDN (Cloudflare)    │── static assets, public images, cached GETs
  Students / Alumni     └─────────┬────────────┘
  Admin staff                     │
                        ┌─────────▼────────────┐
                        │  Nginx / LB (TLS)    │
                        └───┬──────────────┬───┘
                            │              │
              ┌─────────────▼──┐      ┌────▼──────────────┐
              │ Frontend (SSR) │      │  API  (Express)   │  × N instances (stateless)
              │ Next.js / React│─────▶│  /api/v1/...      │
              └────────────────┘      └──┬──────┬───────┬─┘
                                         │      │       │ enqueue jobs
                               ┌─────────▼┐  ┌──▼────┐  ┌▼─────────────┐
                               │ MongoDB  │  │ Redis │◀─│ Worker       │ × M instances
                               │ (replica │  │ cache,│  │ (BullMQ)     │
                               │  set)    │  │ queue,│  │ email, PDF,  │
                               └──────────┘  │ rate  │  │ reminders,   │
                                             │ limit │  │ backups,     │
                                             └───────┘  │ imports      │
                                                        └──┬───────┬───┘
                                        ┌──────────────────▼┐   ┌──▼───────────────┐
                                        │ Object storage    │   │ Email provider   │
                                        │ (S3 / R2 / MinIO) │   │ (SES/Brevo/SMTP) │
                                        │ public + private  │   │ + bounce webhook │
                                        └───────────────────┘   └──────────────────┘
```

**Two process types from the same codebase:**
- `src/server.js` → HTTP API. Validates, authorizes, reads/writes DB, enqueues jobs. Fast responses only.
- `src/worker.js` → BullMQ workers + repeatable (cron) jobs. Anything slow, retryable or scheduled.

> SEO note: Part A needs SEO (meta, schema, sitemap, speed). The public frontend should be **SSR/SSG (Next.js)** or prerendered. The backend provides the content API, `sitemap.xml` data and the redirect map. This doc covers the backend.

---

## 3. Folder structure

```
Backend/
├─ docs/
├─ src/
│  ├─ server.js                 # starts HTTP server (API process)
│  ├─ worker.js                 # starts BullMQ workers + schedulers
│  ├─ app.js                    # express app: middleware + route mounting
│  │
│  ├─ config/
│  │  ├─ env.js                 # zod-validated env (fail fast on boot)
│  │  ├─ db.js                  # mongoose connect, pool, graceful close
│  │  ├─ redis.js               # ioredis clients (cache / queue)
│  │  └─ constants.js           # enums: roles, statuses, queue names
│  │
│  ├─ core/                     # framework-level, no business logic
│  │  ├─ errors/                # AppError, NotFound, Forbidden, Conflict...
│  │  ├─ http/                  # asyncHandler, response helpers, pagination
│  │  ├─ middlewares/
│  │  │  ├─ requestId.js
│  │  │  ├─ authenticate.js     # verifies JWT, sets req.auth {sub, typ, perms}
│  │  │  ├─ authorize.js        # authorize('results:publish')
│  │  │  ├─ validate.js         # zod schema → req.body/query/params
│  │  │  ├─ rateLimit.js        # redis-backed limiters (login, otp, forms)
│  │  │  ├─ captcha.js          # Turnstile / reCAPTCHA verify
│  │  │  ├─ upload.js           # multer memory/stream + type/size checks
│  │  │  ├─ cache.js            # cacheGet('public:pages', ttl) + tag invalidation
│  │  │  ├─ sanitize.js         # strip $ / . keys (Mongo operator injection)
│  │  │  └─ errorHandler.js
│  │  ├─ logger.js              # pino + request id
│  │  ├─ events.js              # in-process event bus (domain events)
│  │  └─ audit.js               # audit.log(req, action, entity, diff)
│  │
│  ├─ lib/                      # adapters to the outside world (swappable)
│  │  ├─ storage/               # storage.put/get/signedUrl/delete (s3 | local)
│  │  ├─ mailer/                # transport (smtp | ses | brevo), renderTemplate
│  │  ├─ sms/                   # (add-on) msg91 / twilio / whatsapp
│  │  ├─ pdf/                   # result + LC PDF renderers (pdfkit) + QR
│  │  ├─ excel/                 # exceljs import/export streaming helpers
│  │  ├─ ics/                   # calendar invite generation
│  │  ├─ meeting/               # (optional) Google Meet / Zoom link
│  │  ├─ otp.js                 # generate/verify OTP (hashed, in Redis)
│  │  ├─ tokens.js              # JWT sign/verify, refresh rotation
│  │  ├─ password.js            # argon2 hash/verify
│  │  └─ counter.js             # atomic sequences (LC serial, ref numbers)
│  │
│  ├─ queues/
│  │  ├─ index.js               # queue definitions (names, default opts)
│  │  ├─ producers.js           # enqueueEmail(), enqueuePdf(), ...
│  │  └─ processors/            # one file per queue, used by worker.js
│  │     ├─ email.processor.js
│  │     ├─ pdf.processor.js
│  │     ├─ import.processor.js
│  │     ├─ reminder.processor.js
│  │     ├─ campaign.processor.js
│  │     └─ maintenance.processor.js   # backups, cleanup, sitemap
│  │
│  ├─ modules/                  # ★ one folder per business feature
│  │  ├─ auth/
│  │  ├─ staff/                 # admin users, roles, permissions
│  │  ├─ cms/                   # pages, menus, banners, settings, redirects
│  │  ├─ posts/                 # news, achievements, circulars, highlights
│  │  ├─ events/                # academic calendar
│  │  ├─ media/                 # albums, photos, videos, files
│  │  ├─ people/                # faculty, advisory board
│  │  ├─ disclosures/           # mandatory public disclosure documents
│  │  ├─ careers/               # jobs + applications
│  │  ├─ inquiries/             # admission / contact inquiries, newsletter
│  │  ├─ academics/             # academic years, classes, divisions
│  │  ├─ students/              # student master, guardians, import, promotion
│  │  ├─ results/               # exams, results, publish, PDFs
│  │  ├─ certificates/          # leaving certificates (LC) + requests
│  │  ├─ verification/          # public verify by ref no / QR
│  │  ├─ alumni/                # registration, directory, spotlight, donations
│  │  ├─ communication/         # email templates, logs, campaigns, opt-out
│  │  ├─ appointments/          # hosts, availability, bookings
│  │  ├─ reports/               # dashboard counts, exports
│  │  └─ system/                # health, settings, backups, audit viewer
│  │
│  └─ routes/
│     └─ index.js               # mounts module routers under /api/v1
│
├─ tests/                       # unit + integration (supertest, mongodb-memory-server)
├─ scripts/                     # seed super admin, migrations, one-off fixes
├─ Dockerfile
└─ docker-compose.yml           # mongo, redis, minio, mailpit for local dev
```

### Inside every module (same shape everywhere)

```
modules/results/
├─ result.model.js        # mongoose schema + indexes
├─ result.validation.js   # zod schemas for each endpoint
├─ result.service.js      # ★ business logic; no req/res here
├─ result.controller.js   # thin: read req → call service → send response
├─ result.routes.js       # router + middleware chain per endpoint
├─ result.events.js       # (optional) listeners: on 'result.published' → enqueue emails
└─ index.js               # exports router + public service API
```

**Rules**
1. Controllers never touch models directly; services do.
2. A module may call another module's **service** (imported from its `index.js`), never its model.
3. Side effects (emails, PDFs, cache bust, audit) are triggered by **domain events** or explicit enqueue calls in the service, never inline network I/O in the request.
4. Services take plain arguments (`actor`, `data`) so they are reusable from routes, workers, scripts and tests.

---

## 4. Request lifecycle

```
request
 → requestId → pino-http logger → helmet → cors(whitelist) → compression
 → express.json({limit:'1mb'}) / cookieParser → sanitize
 → globalRateLimit
 → router (/api/v1/<audience>/<module>)
     → [rateLimit specific] → [captcha] → authenticate → authorize('perm')
     → validate(zodSchema) → controller → service → (db / cache / enqueue)
 → response envelope
 → errorHandler (maps AppError / ZodError / Mongo dup key → JSON)
```

### API namespaces (by audience)

| Prefix | Who | Auth |
|---|---|---|
| `/api/v1/public/*` | Website visitors | none (rate limited, captcha on forms) |
| `/api/v1/auth/*` | Everyone logging in | none → issues tokens |
| `/api/v1/admin/*` | Staff | JWT `typ=staff` + permission |
| `/api/v1/student/*` | Student / parent | JWT `typ=student` (own data only) |
| `/api/v1/alumni/*` | Approved alumni | JWT `typ=alumni` |
| `/api/v1/webhooks/*` | Email provider | signature check |
| `/health/live`, `/health/ready` | Load balancer | none |

### Response envelope

```json
// success
{ "success": true, "data": { ... }, "meta": { "page": 1, "limit": 20, "total": 154 } }
// error
{ "success": false, "error": { "code": "SLOT_TAKEN", "message": "This slot was just booked", "details": [] }, "requestId": "..." }
```

- Pagination: `?page=&limit=` (max 100) for admin tables; cursor (`?after=<id>`) for logs/feeds.
- Filtering: `?status=&academicYear=&class=` whitelisted per endpoint via zod.
- Sorting: `?sort=-createdAt` whitelisted.

---

## 5. Authentication & authorization

### 5.1 Principal types

| Type | Collection | Login | Notes |
|---|---|---|---|
| `staff` | `staff_users` | email + password (+ optional email OTP 2FA) | RBAC roles |
| `student` | `students` (credentials embedded) | admission no. + DOB first time → set password; then admission no. + password; optional OTP to registered mobile/email | One account per student, shared by parent |
| `alumni` | `alumni` | email + password, email OTP verify on signup | Must be `approved` by admin |
| visitor | — | email/phone OTP only for booking | short-lived `visitor` token scoped to one action |

### 5.2 Tokens
- **Access token**: JWT, 15 min, in `Authorization: Bearer`. Claims: `sub, typ, role, perms_version, sid`.
- **Refresh token**: random 256-bit, stored **hashed** in `sessions` collection, sent as `httpOnly; Secure; SameSite=Strict` cookie, path `/api/v1/auth`. **Rotated** on every refresh; reuse of an old token → revoke the whole session family (theft detection).
- Session timeout: refresh TTL 7 days for students/alumni, 12 h idle for staff (configurable).
- Logout / "log out all devices" = delete sessions.
- Password change / role change → bump `tokenVersion`, existing tokens rejected.

### 5.3 RBAC for staff (permission-based, roles are just bundles)

```
roles (DB, editable by Super Admin)
  super_admin   → '*'
  admin         → everything except staff:manage, system:backup
  office_exam   → students:*, results:*, certificates:*, appointments:*, communication:send
  content_editor→ cms:*, posts:*, events:*, media:*, people:*, disclosures:*, careers:*
```

Permissions are strings `resource:action` (`results:publish`, `certificates:approve`). Role→permissions map is cached in Redis and invalidated on change. Route usage:

```js
router.post('/results/:id/publish', authenticate('staff'), authorize('results:publish'), controller.publish);
```

Students/alumni have no permissions; services enforce **ownership** (`studentId === req.auth.sub`).

### 5.4 Brute-force & account protection
- Redis rate limiters: login 5/15 min per (identifier + IP), OTP send 3/10 min, OTP verify 5 attempts then OTP burned.
- Progressive lockout on staff accounts (`failedAttempts`, `lockedUntil`).
- All logins (success/fail, IP, UA) → `login_logs` (TTL 1 year).
- OTPs: 6 digits, stored **hashed** in Redis with 5-min TTL, never in Mongo.

---

## 6. Data layer (MongoDB)

Full schema list: see [02-DATA-MODEL.md](02-DATA-MODEL.md).

Principles:
- **Replica set** always (even a single-node one locally) → enables transactions and change streams.
- Every collection: `timestamps`, `createdBy/updatedBy` where staff edits it.
- **Soft delete** (`deletedAt`) for content & student data; hard delete only via retention jobs.
- Indexes designed per query (listed in data model doc). `autoIndex: false` in production; indexes created by a migration script.
- Use `.lean()` for all read paths, projections for list endpoints.
- Big lists (results, students, email logs) are always paginated; exports use **cursors + streaming** to Excel, never `find()` everything into memory.
- **Atomic counters** collection for LC serial numbers and reference numbers (`findOneAndUpdate({$inc})`) — gap-free per academic year when used inside a transaction.
- Transactions only where needed: LC issue (serial + status), appointment booking, class promotion.

---

## 7. Caching strategy

| Layer | What | Invalidation |
|---|---|---|
| CDN | public images/PDFs (public bucket), `GET /public/*` with `Cache-Control: public, s-maxage=60, stale-while-revalidate=600` | short TTL + purge API on publish (optional) |
| Redis (app cache) | public CMS responses (home, menus, pages, calendar month, gallery lists), role→perm map, settings | **tag-based**: key `cache:public:pages:<slug>` registered under tag `cms`; on CMS write the service emits `cms.changed` → delete all keys for the tag |
| HTTP | `ETag` on public GETs → 304s | automatic |

Portal data (results, LCs, profiles) is **not** cached in shared caches (`Cache-Control: private, no-store`).

---

## 8. Background jobs (BullMQ on Redis)

| Queue | Jobs | Retry policy |
|---|---|---|
| `email` | send single transactional email (OTP, result published, LC ready, appointment status, inquiry alert) | 5 attempts, exponential backoff; final failure → EmailLog `failed` |
| `campaign` | expand bulk email (class/division/batch) into recipients in chunks of 500 → enqueue `email` jobs | 3 |
| `pdf` | generate result PDF / LC PDF with QR + reference no. → upload to private storage | 3 |
| `import` | Excel import of students / results / alumni (validate rows, upsert, produce error report Excel) | 1 (idempotent, resumable by row) |
| `reminder` | appointment reminders (delayed jobs: 24 h and 1 h before), cancelled if appointment changes | 3 |
| `maintenance` (repeatable) | nightly `mongodump` → storage (30-day retention), cleanup expired OTP/sessions/temp files, regenerate sitemap, mark no-shows | 2 |

Worker concurrency and email rate (e.g. 14/sec for SES) are configured per queue. Jobs carry IDs that make them **idempotent** (e.g. `email:result-published:<resultId>:<recipient>`), so a retry or double-click never sends twice.

**Result-day flow (the main spike):**
1. Admin uploads Excel → `import` job validates & inserts results as `draft`.
2. Admin clicks *Publish* for exam X → service marks results `published`, emits `results.published`.
3. Listener enqueues one `pdf` job per student (pre-generate) and one `email` job per student/parent.
4. Students hit the portal → API returns a **signed URL** to the ready PDF (no CPU work per request). If a PDF is missing, it is generated on demand once and stored.

---

## 9. Files & storage

- Abstraction `lib/storage` with `put(stream, key, {visibility})`, `getSignedUrl(key, ttl)`, `delete(key)`. Drivers: `s3` (AWS S3 / Cloudflare R2 / DigitalOcean Spaces / MinIO) and `local` (dev).
- Two buckets/prefixes:
  - `public/` — CMS images, gallery, brochures, disclosures, circulars → served via CDN.
  - `private/` — results, LCs, student/alumni photos, job CVs, imports, backups → **only** via signed URLs (5 min) after an authorization check, and every download is written to `download_logs` (B2 #9).
- Uploads: size limits per type, MIME detected from bytes (`file-type`), allowed lists (images: jpg/png/webp; docs: pdf; imports: xlsx/csv), images resized to webp variants (`sharp`) in a job, filenames randomized (`<uuid>.<ext>`).
- `files` collection keeps metadata (key, size, mime, owner, visibility) so orphaned files can be cleaned.

---

## 10. Email architecture (B4)

```
service ──emit event──▶ listener ──▶ communication.send({templateKey, to, data, category})
                                         │ check suppression/opt-out (non-essential only)
                                         │ create EmailLog(status=queued)
                                         ▼
                                     email queue ──▶ worker: render template (handlebars)
                                                       → provider.send() → EmailLog(sent, providerId)
provider webhook (bounce/complaint/delivered) ──▶ /webhooks/email → EmailLog update → suppression list
```

- **Templates** in DB (`email_templates`): key, subject, HTML with placeholders `{{student.name}}`, editable by admin, seeded defaults, branded layout wrapper. Rendered with Handlebars (auto-escaping).
- **Categories**: `transactional` (OTP, password, LC ready — always sent) vs `announcement` (bulk — respects opt-out via signed unsubscribe link, `List-Unsubscribe` header).
- **Delivery log** with resend action. Bounces → suppression list.
- **Domain auth**: SPF, DKIM, DMARC set on school domain (ops checklist).
- **Two-way mail (optional)**: inbound parse webhook (SES/Brevo inbound) → match `reply+<token>@school.domain` → attach to appointment/student thread.
- Provider adapter: `smtp` (nodemailer), `ses`, `brevo` — switch via `EMAIL_PROVIDER` env.

---

## 11. Appointment engine (B5)

- **Host** = person or department (`appointment_hosts`): weekly working hours, slot duration, buffer, daily limit, booking window (e.g. max 30 days ahead), min notice (e.g. 12 h), who can book (students / visitors / both).
- **Holidays & blocked times** (`appointment_blocks`) — school holidays + host leave.
- **Slot generation** is computed on the fly: `hours − blocks − existing active bookings`, respecting buffer & daily limit. Nothing pre-stored → no cleanup, easy to change rules.
- **No double booking** guaranteed by the DB:
  - Slots are on a fixed grid, so a **unique partial index** on `{hostId, startAt}` where `status ∈ {requested, approved, rescheduled}` makes the second insert fail → `409 SLOT_TAKEN`.
  - Daily limit checked inside a transaction.
- **State machine** (enforced in service, every transition stored in `history[]`):

```
requested ─approve─▶ approved ─complete─▶ completed
    │                   │  └─no-show─▶ no_show
    │                   ├─reschedule (admin)─▶ approved (new time)
    ├─propose time─▶ proposed ─accept─▶ approved / ─decline─▶ cancelled
    ├─reject─▶ rejected
    └─cancel (student/admin)─▶ cancelled
```

- On every transition: email (student + staff), `.ics` attachment (`lib/ics`), reminder jobs re-scheduled. Optional Google Meet/Zoom link via `lib/meeting`.
- Visitors: OTP (or captcha) required, max N pending requests per phone/email.

---

## 12. Documents, QR and public verification (B2)

- On PDF generation, each result/LC gets `refNo` (e.g. `LC-2026-000123`, from counter) and a random `verifyToken` (unguessable).
- QR encodes `https://<school-domain>/verify/<verifyToken>`.
- `GET /public/verify/:token` returns **minimal** data (name masked partially, class, document type, issue date, status valid/revoked) — no marks, no DOB. Also searchable by `refNo` + DOB.
- Revoking/duplicate-issuing an LC marks the old one `superseded`; verification shows that.

---

## 13. Security checklist (maps to Technical §9.6 and Contract §12.10)

- `helmet`, strict CORS whitelist, `trust proxy` set correctly, HTTPS only, HSTS.
- Input: zod validation on every route (`strict()` objects — unknown keys rejected), Mongo operator sanitization, no user input in `$where`/regex without escaping.
- XSS: CMS rich text sanitized server-side (`sanitize-html` allow-list) before saving.
- CSRF: API uses Bearer tokens; the only cookie (refresh) is `SameSite=Strict` + path-scoped + double-submit token on `/auth/refresh`.
- Rate limits (global + per route), captcha on public forms.
- Secrets only in env/secret manager; `env.js` validates them at boot.
- Passwords: argon2id. OTPs/refresh tokens/reset tokens stored hashed.
- Private files via short-lived signed URLs + download audit.
- Audit log for every admin write (who, what, before/after diff, IP).
- **Student data protection (DPDP Act 2023)**: collect minimum, consent note on forms, alumni privacy controls (what is visible in directory), data export/delete on request, encryption at rest (Atlas / encrypted disk), backups encrypted.
- Dependency scanning (`npm audit` in CI), no `eval`, error responses never leak stack traces in production.

---

## 14. Observability & operations

- **Logging**: pino JSON logs with `requestId`, user id, latency; ship to Loki/Better Stack/CloudWatch.
- **Errors**: Sentry (API + worker).
- **Health**: `/health/live` (process up), `/health/ready` (Mongo + Redis ping).
- **Queue dashboard**: Bull Board mounted at `/admin/queues` (super admin only).
- **Graceful shutdown**: on SIGTERM stop accepting requests, finish in-flight, close workers, then DB.
- **Backups**: nightly `mongodump --gzip` to private storage, 30-day lifecycle rule; monthly restore test on staging. (Or Atlas continuous backup.)

---

## 15. Environments & deployment

| Env | Purpose |
|---|---|
| local | `docker-compose`: mongo (replica set), redis, minio, mailpit |
| staging | same as prod, smaller; client UAT (Technical §9.9) |
| production | see below |

**Starting production setup (fits this school size):**
- 1 VPS 2–4 vCPU / 4–8 GB (DigitalOcean / AWS Lightsail / Hetzner) running Docker: Nginx, API ×2, Worker ×1, Redis.
- MongoDB Atlas M10 (or self-hosted replica set) — managed backups.
- Cloudflare in front (DNS, SSL, CDN, WAF), R2/S3 for files.
- CI/CD: GitHub Actions → lint + test → build image → deploy to staging → manual promote to prod.

**Scaling path (no code changes needed):**
1. More API replicas (stateless) behind the load balancer.
2. Separate worker machine; increase per-queue concurrency.
3. Bigger Mongo tier / read preference `secondaryPreferred` for reports & exports.
4. Extract a hot module (e.g. communication) into its own service if ever required — module boundaries already allow it.

---

## 16. Key packages

| Purpose | Package |
|---|---|
| Web | `express@5`, `helmet`, `cors`, `compression`, `cookie-parser` |
| Validation | `zod` |
| DB | `mongoose` |
| Cache / queue | `ioredis`, `bullmq`, `rate-limiter-flexible` |
| Auth | `jsonwebtoken`, `argon2` |
| Files | `multer`, `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`, `file-type`, `sharp` |
| Docs | `pdfkit`, `qrcode`, `exceljs`, `ics` |
| Email | `nodemailer` (+ provider SDK if SES/Brevo), `handlebars`, `sanitize-html` |
| Logs | `pino`, `pino-http` |
| Testing | `vitest`, `supertest`, `mongodb-memory-server` |
| Dev | `nodemon`, `eslint`, `prettier` |

Related docs: [02-DATA-MODEL.md](02-DATA-MODEL.md) · [03-API-SPEC.md](03-API-SPEC.md) · [04-IMPLEMENTATION-PLAN.md](04-IMPLEMENTATION-PLAN.md)
