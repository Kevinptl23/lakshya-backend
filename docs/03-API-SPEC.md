# API Specification (v1)

Base: `/api/v1`. All bodies JSON unless marked *multipart*. Perm = staff permission required.

---

## Auth — `/auth`

| Method | Path | Purpose |
|---|---|---|
| POST | `/auth/staff/login` | email + password → access token (+ OTP step if 2FA) |
| POST | `/auth/staff/verify-otp` | complete 2FA |
| POST | `/auth/student/login` | admissionNo + password |
| POST | `/auth/student/first-login` | admissionNo + DOB → one-time setup token |
| POST | `/auth/student/set-password` | setup token + new password |
| POST | `/auth/student/otp/request` / `otp/verify` | OTP login to registered mobile/email |
| POST | `/auth/alumni/register` | registration form (*multipart* for photo) |
| POST | `/auth/alumni/verify-email` | OTP / link verify |
| POST | `/auth/alumni/login` | email + password (only `approved`) |
| POST | `/auth/visitor/otp/request` / `otp/verify` | visitor token for booking |
| POST | `/auth/forgot-password` / `reset-password` | all principal types (`typ` in body) |
| POST | `/auth/refresh` | rotate refresh cookie → new access token |
| POST | `/auth/logout` / `logout-all` | revoke session(s) |
| GET | `/auth/me` | current principal |

---

## Public — `/public` (no auth, cached, rate limited)

| Method | Path | Purpose |
|---|---|---|
| GET | `/public/settings` | site settings, social, fast facts |
| GET | `/public/menus/:location` | header/footer menus |
| GET | `/public/home` | aggregated: banners, highlights, focus-on, latest news, upcoming events, latest albums |
| GET | `/public/pages/:slug` | page content + SEO |
| GET | `/public/posts?type=&year=&category=&page=` | news / achievements / circulars / menus |
| GET | `/public/posts/:type/:slug` | single post |
| GET | `/public/events?from=&to=` | calendar (month view) |
| GET | `/public/albums?year=` · `/public/albums/:slug` | gallery |
| GET | `/public/videos` | YouTube list |
| GET | `/public/people?type=` | faculty / advisory |
| GET | `/public/disclosures` | mandatory disclosure |
| GET | `/public/jobs` · `/public/jobs/:id` | careers |
| POST | `/public/jobs/:id/apply` | *multipart* CV, captcha |
| POST | `/public/inquiries` | admission / contact form, captcha → admin inbox + email alert |
| POST | `/public/subscribe` · GET `/public/unsubscribe/:token` | newsletter |
| GET | `/public/redirects` | redirect map for frontend middleware |
| GET | `/public/sitemap` | URLs + lastmod for sitemap.xml |
| GET | `/public/verify/:token` · POST `/public/verify` (refNo + DOB) | LC / result verification |
| GET | `/public/appointments/hosts` | hosts open to visitors |
| GET | `/public/appointments/hosts/:id/slots?date=` | free slots |
| POST | `/public/appointments` | visitor booking (visitor token or captcha) |

---

## Student portal — `/student` (typ=student, own data only)

| Method | Path | Purpose |
|---|---|---|
| GET/PATCH | `/student/profile` | view; update guardian contact (verification required) |
| POST | `/student/change-password` | |
| GET | `/student/results?academicYearId=` | published results history |
| GET | `/student/results/:id/download` | → signed URL (logged) |
| GET | `/student/certificates` | LCs + request status |
| POST | `/student/certificates/request` | online LC request |
| GET | `/student/certificates/:id/download` | → signed URL (logged) |
| GET | `/student/downloads` | own download history |
| GET | `/student/appointments` | list |
| GET | `/student/appointments/hosts` · `/hosts/:id/slots?date=` | availability |
| POST | `/student/appointments` | request |
| POST | `/student/appointments/:id/cancel` · `/reschedule-request` · `/accept-proposal` | |
| GET | `/student/appointments/:id/ics` | calendar file |
| PATCH | `/student/preferences` | announcement email opt-out |

---

## Alumni — `/alumni` (typ=alumni, approved)

| Method | Path | Purpose |
|---|---|---|
| GET/PATCH | `/alumni/profile` | profile + privacy settings (*multipart* photo) |
| GET | `/alumni/directory?batch=&city=&profession=&q=` | respects privacy flags |
| GET | `/alumni/directory/:id` | |
| GET | `/alumni/news` · `/alumni/events` · `/alumni/gallery` · `/alumni/stories` | |
| POST/DELETE | `/alumni/events/:id/register` | |
| POST | `/alumni/pledges` | donation / mentorship interest |

---

## Admin — `/admin` (typ=staff)

| Area | Endpoints (REST CRUD unless noted) | Perm |
|---|---|---|
| Dashboard | GET `/admin/dashboard` (counts, recent activity) | `dashboard:view` |
| Staff & roles | `/admin/staff`, `/admin/roles` | `staff:manage` |
| Settings | GET/PUT `/admin/settings` | `settings:manage` |
| Pages / menus / banners / redirects | `/admin/pages`, `/admin/menus`, `/admin/banners`, `/admin/redirects` | `cms:write` |
| Posts | `/admin/posts` (+ `/:id/publish`) | `posts:write` |
| Events | `/admin/events` | `events:write` |
| Media | `/admin/albums`, `/admin/media`, POST `/admin/uploads` (*multipart*) | `media:write` |
| People / disclosures / jobs | `/admin/people`, `/admin/disclosures`, `/admin/jobs`, `/admin/job-applications` | `content:write`, `careers:manage` |
| Inquiries / subscribers | `/admin/inquiries`, `/admin/subscribers`, GET `…/export` (xlsx) | `inquiries:manage` |
| Academic setup | `/admin/academic-years`, `/admin/classes` | `academics:manage` |
| Students | `/admin/students`, POST `/admin/students/import` (*multipart*), GET `/admin/import-jobs/:id`, POST `/admin/students/promote`, POST `/admin/students/:id/reset-credentials` | `students:*` |
| Exams & results | `/admin/exams`, POST `/admin/exams/:id/results/import`, GET/PATCH `/admin/results`, POST `/admin/exams/:id/publish` · `/unpublish` | `results:*` |
| Certificates (LC) | `/admin/certificates`, POST `/:id/approve` · `/reject` · `/issue` · `/duplicate`, POST `/admin/certificates/upload` | `certificates:*` |
| Alumni | `/admin/alumni`, POST `/:id/approve` · `/reject`, `/admin/alumni-events`, `/admin/alumni-stories`, `/admin/alumni/pledges`, GET `/admin/alumni/export?batch=` | `alumni:manage` |
| Email | `/admin/email-templates`, `/admin/campaigns` (+ `/:id/send` · `/schedule` · `/cancel`), GET `/admin/email-logs`, POST `/admin/email-logs/:id/resend`, `/admin/suppressions` | `communication:*` |
| Appointments | `/admin/appointment-hosts`, `/admin/appointment-blocks`, `/admin/appointments` (create direct), POST `/:id/approve` · `/reject` · `/propose` · `/reschedule` · `/complete` · `/no-show`, GET `/admin/appointments/calendar?view=week&from=&hostId=`, GET `/admin/appointments/export` | `appointments:*` |
| Reports & logs | GET `/admin/reports/:name`, `/admin/audit-logs`, `/admin/login-logs` | `reports:view`, `audit:view` |
| System | POST `/admin/system/backup`, GET `/admin/system/backups`, `/admin/queues` (Bull Board) | `system:backup` |

---

## Webhooks — `/webhooks`

| Method | Path | Purpose |
|---|---|---|
| POST | `/webhooks/email/events` | delivered / bounce / complaint (signature verified) |
| POST | `/webhooks/email/inbound` | optional two-way mail |

---

## Error codes (stable, for frontend)

`VALIDATION_ERROR` 400 · `UNAUTHENTICATED` 401 · `TOKEN_EXPIRED` 401 · `FORBIDDEN` 403 · `NOT_FOUND` 404 · `CONFLICT` / `DUPLICATE` 409 · `SLOT_TAKEN` 409 · `DAILY_LIMIT_REACHED` 409 · `INVALID_TRANSITION` 409 · `ACCOUNT_LOCKED` 423 · `RATE_LIMITED` 429 · `OTP_INVALID` 400 · `OTP_EXPIRED` 400 · `FILE_TYPE_NOT_ALLOWED` 415 · `FILE_TOO_LARGE` 413 · `INTERNAL` 500
