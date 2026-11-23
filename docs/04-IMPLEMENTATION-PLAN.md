# Implementation Plan (phase-wise)

Each phase ends with: endpoints working, zod validation, tests (integration via supertest), seed data, and the Postman/Bruno collection updated. Phases are ordered by dependency — later modules reuse auth, storage, queue and email built earlier.

---

## Phase 0 — Foundation (core platform)
**Goal:** a production-grade skeleton every module plugs into.

- [ ] Restructure current starter into `config/ core/ lib/ modules/ queues/` (see architecture §3); move existing `user` sample into `modules/staff`.
- [ ] `config/env.js` with zod (PORT, MONGODB_URI, REDIS_URL, JWT secrets, CLIENT_URLS, STORAGE_*, EMAIL_*, APP_URL).
- [ ] Mongo connect (replica set), Redis client, graceful shutdown.
- [ ] Core middleware: requestId, pino-http, helmet, cors whitelist, compression, sanitize, rate limiter, validate(zod), errorHandler + `AppError` classes, response helpers, pagination helper.
- [ ] `/health/live`, `/health/ready`.
- [ ] `docker-compose.yml`: mongo (rs), redis, minio, mailpit.
- [ ] ESLint + Prettier, vitest + supertest + mongodb-memory-server, GitHub Actions CI.
- [ ] `src/worker.js` with BullMQ bootstrapped (empty processors).

## Phase 1 — Auth, staff, RBAC, audit
- [ ] `roles`, `staff_users`, `sessions`, `login_logs`, `audit_logs` models.
- [ ] argon2 passwords, JWT access + rotating refresh cookie, logout / logout-all.
- [ ] `authenticate(typ)`, `authorize(perm)` middleware; role-permission cache in Redis.
- [ ] Forgot/reset password, staff 2FA via email OTP (`lib/otp`).
- [ ] Lockout + login rate limits; login log.
- [ ] `scripts/seed-super-admin.js`, system roles seed.
- [ ] Audit log helper wired into all admin writes.

## Phase 2 — Files, email core, queues
- [ ] `lib/storage` (s3 + local drivers), `files` model, upload middleware (type sniffing, size limits), `sharp` image variants job.
- [ ] `lib/mailer` provider adapters (smtp first), `email_templates` (seed defaults), `email_logs`, `email` queue + processor, idempotent job ids.
- [ ] Webhook endpoint for delivery/bounce → suppression list.
- [ ] Now OTP / reset emails from Phase 1 go through the queue.

## Phase 3 — Public website CMS (Part A + B1 #4–7)
- [ ] `site_settings`, `pages` (blocks + SEO), `menus`, `banners`, `redirects`.
- [ ] `posts` (news, achievements, circulars, highlights, focus-on, food menu, activity schedule).
- [ ] `events` calendar, `albums` + `media` (images + YouTube).
- [ ] `people`, `disclosures`, `jobs` + `job_applications`, `inquiries` (+ admin email alert), `subscribers` (+ unsubscribe).
- [ ] Public read endpoints + `/public/home` aggregate, Redis tag cache + ETag, sitemap & redirect endpoints.
- [ ] Captcha on public forms; Excel export for inquiries / applications / subscribers (`lib/excel` streaming).
- [ ] Content migration script(s) for old site pages + redirect import.

## Phase 4 — Academics, students, results (B1 #8–10, B2)
- [ ] `academic_years`, `classes`, `students` (guardians embedded).
- [ ] Excel import pipeline: upload → `import_jobs` → `import` queue → row validation → upsert → error report xlsx.
- [ ] Class promotion (transaction, writes `history`).
- [ ] Student auth: first-login (admissionNo + DOB) → set password; password login; optional OTP login; reset.
- [ ] `exams`, `results`: bulk import, edit, publish/unpublish, withhold.
- [ ] `lib/pdf` result template + QR (`qrcode`), `counters` for refNo, `pdf` queue; pre-generate on publish.
- [ ] Student endpoints: results history, signed download URL, `download_logs`.
- [ ] Event `results.published` → email to guardians.

## Phase 5 — Leaving certificates + verification (B1 #11, B2 #5–8)
- [ ] `leaving_certificates` with state machine + history, serial numbers per academic year (transaction).
- [ ] Generate (template) or upload (scanned PDF) LC; approval flow; duplicate issue (`supersedes`).
- [ ] Student online LC request + status tracking; "LC ready" email.
- [ ] Public verification endpoints (token / refNo + DOB) with minimal data and rate limit.

## Phase 6 — Communication module (B4 full)
- [ ] Template editor endpoints (preview with sample data, placeholder list).
- [ ] Campaigns: audience builder (class / division / selected students / alumni batch / subscribers), attachments, schedule, `campaign` queue chunking, stats.
- [ ] Delivery log UI endpoints, resend, suppression management, opt-out preferences + `List-Unsubscribe`.
- [ ] Domain setup checklist (SPF/DKIM/DMARC) + switch provider to SES/Brevo for production.
- [ ] (Optional) inbound two-way mail threads.

## Phase 7 — Appointments (B5)
- [ ] `appointment_hosts`, `appointment_blocks`, slot generator service (unit-tested heavily: buffers, holidays, daily limit, notice, timezone `Asia/Kolkata`).
- [ ] Booking with unique partial index + transaction for daily limit → `SLOT_TAKEN` / `DAILY_LIMIT_REACHED`.
- [ ] State machine (approve / reject / propose / reschedule / cancel / complete / no-show) with history.
- [ ] Emails on every transition + `.ics` attachment; reminder delayed jobs (24 h, 1 h) re-scheduled on change.
- [ ] Student, visitor (OTP/captcha) and admin-direct booking; calendar view endpoint; reports & Excel export.
- [ ] (Optional) Google Meet / Zoom link, Google Calendar sync.

## Phase 8 — Alumni (B3, B1 #12)
- [ ] Registration (+ photo), email OTP verify, admin approval → welcome email.
- [ ] Profile + privacy controls; directory search (indexes + text search, privacy-filtered projection).
- [ ] Alumni news/events/registrations, spotlight stories, pledges.
- [ ] Batch-wise bulk email (reuses campaigns), batch reports + export.

## Phase 9 — Reports, dashboard, ops hardening (B1 #3, #13, #14; Technical §9)
- [ ] Dashboard counts (cached 60 s), recent activity from audit log, report endpoints + exports.
- [ ] Nightly backup job (mongodump → private storage, 30-day lifecycle) + manual backup trigger; restore runbook.
- [ ] Bull Board, Sentry, log shipping, uptime checks.
- [ ] Security pass: OWASP checklist, `npm audit`, rate-limit review, penetration-style tests on auth & file access.
- [ ] Load test (k6) of result-day scenario: e.g. 2,000 students downloading within 10 minutes.
- [ ] Staging deploy, UAT, production deploy, handover docs (contract: source + DB + credentials).

## Later / add-ons (section 10) — each is a new module
SMS/WhatsApp (`lib/sms` adapter + notification channel), fee receipts & payment gateway (Razorpay, webhook-driven), attendance/timetable, online admission with documents + payment, multi-language content (`locale` field on pages/posts), parent mobile app (same API + push notifications), FAQ chatbot.

---

## Definition of done (every endpoint)
1. zod schema for params/query/body (strict).
2. `authenticate` + `authorize` (or explicit ownership check).
3. Service holds the logic; controller ≤ 15 lines.
4. Audit log for admin writes; cache invalidation for public content.
5. Integration test: happy path + auth failure + validation failure.
6. Indexes exist for its queries (checked with `explain()` on non-trivial ones).
