# Data Model (MongoDB collections)

Conventions: every collection has `_id`, `createdAt`, `updatedAt` (Mongoose timestamps). Staff-edited collections also have `createdBy`, `updatedBy` (ref `StaffUser`). Content & people data use soft delete `deletedAt: Date|null`. `→` means ObjectId reference.

---

## 1. Auth & staff

### `staff_users`
| Field | Type | Notes |
|---|---|---|
| name, email, phone | String | email unique, lowercase |
| passwordHash | String | argon2id, `select: false` |
| roleId | → roles | |
| status | enum `active, disabled` | |
| twoFactorEnabled | Boolean | email OTP on login |
| failedAttempts, lockedUntil | Number, Date | brute-force lockout |
| tokenVersion | Number | bump to invalidate tokens |
| lastLoginAt | Date | |

Indexes: `{email:1}` unique.

### `roles`
`name` (unique), `label`, `permissions: [String]`, `isSystem: Boolean` (system roles cannot be deleted).

### `sessions`
`principalId`, `principalType (staff|student|alumni)`, `refreshTokenHash`, `familyId`, `userAgent`, `ip`, `expiresAt`, `revokedAt`.
Indexes: `{refreshTokenHash:1}` unique, `{principalId:1}`, TTL on `expiresAt`.

### `login_logs`
`principalId`, `principalType`, `identifier`, `success`, `reason`, `ip`, `userAgent`, `createdAt`.
Indexes: `{principalId:1, createdAt:-1}`, TTL 365 days on `createdAt`.

### `audit_logs`
`actorId`, `actorType`, `action` (e.g. `result.publish`), `entity`, `entityId`, `diff` (before/after, sensitive fields stripped), `ip`, `requestId`.
Indexes: `{entity:1, entityId:1, createdAt:-1}`, `{actorId:1, createdAt:-1}`.

---

## 2. CMS & public content (Part A)

### `pages`
| Field | Notes |
|---|---|
| slug (unique), title, section (`about, policies, curriculum, facilities, admissions, custom`) | |
| blocks: `[{ type, data }]` | flexible content blocks: `richText, image, gallery, cards, faq, download, video, cta` |
| seo: `{ metaTitle, metaDescription, ogImage, canonical, schemaJson }` | |
| status `draft/published`, publishedAt, order | |

### `menus`
`location (header|footer|quick_links)`, `items: [{ label, url|pageId, children[] , order }]`.

### `banners`
`title, subtitle, image (fileId), link, order, active, startAt, endAt`.

### `site_settings` (single document, key-value groups)
school name, contact, address, map embed, social links, WhatsApp number, GA id, vision/mission/motto, fast facts, brochure file, email sender, appointment defaults.

### `redirects`
`from` (unique), `to`, `code (301|302)`, `hits`. For old-URL migration (A #23).

### `posts` — one collection for feed-type content
| Field | Notes |
|---|---|
| type | `news, achievement, circular, highlight, focus_on, activity_schedule, food_menu` |
| title, slug (unique per type), excerpt, body (sanitized HTML), coverImage | |
| category, year, tags | achievements filter by year/category (A #14) |
| attachments: [fileId] | downloadable circulars/menus |
| status, publishedAt, pinned | |

Indexes: `{type:1, status:1, publishedAt:-1}`, `{type:1, year:1, category:1}`, text index on `title, excerpt`.

### `events` (academic calendar)
`title, description, startAt, endAt, allDay, category (holiday|exam|event|ptm), location, isHighlight, audience (public|students|alumni)`.
Indexes: `{startAt:1, endAt:1}`.

### `albums` / `media`
- `albums`: `title, slug, year, coverFileId, eventDate, status, order`.
- `media`: `albumId, type (image|video), fileId | youtubeId, caption, order`.
Indexes: `{year:-1, eventDate:-1}`, `{albumId:1, order:1}`.

### `files`
`key, bucketVisibility (public|private), mime, size, originalName, variants {thumb, medium}, ownerType, ownerId, uploadedBy`.

### `people`
`type (faculty|advisory|management|founder)`, `name, designation, department, qualification, photoFileId, bio, order, active`.

### `disclosures`
`section` (as per CBSE/board mandatory disclosure headings), `title, fileId | value, order, updatedAt`.

### `jobs` / `job_applications`
- `jobs`: `title, department, description, qualifications, openings, lastDate, status`.
- `job_applications`: `jobId, name, email, phone, experience, resumeFileId (private), status (new|shortlisted|rejected|hired), notes`.

### `inquiries`
`type (admission|contact|brochure)`, `name, email, phone, grade, message, source, status (new|in_progress|closed), assignedTo, notes[]`.
Indexes: `{type:1, status:1, createdAt:-1}`.

### `subscribers`
`email (unique), status (subscribed|unsubscribed), source, unsubscribedAt`.

---

## 3. Academics & students (B1, B2)

### `academic_years`
`label ("2026-27"), startDate, endDate, isCurrent (only one true)`.

### `classes`
`name ("Grade 5"), order, divisions: ["A","B"]`.

### `students`
| Field | Notes |
|---|---|
| admissionNo | unique |
| firstName, lastName, dob, gender, photoFileId | |
| current: `{ academicYearId, classId, division, rollNo }` | |
| history: `[{ academicYearId, classId, division, rollNo, result (promoted/detained/left) }]` | class promotion (B1 #8) |
| guardians: `[{ relation, name, email, phone, emailVerified, isPrimary }]` | parent emails (B4 #2) |
| auth: `{ passwordHash, passwordSetAt, failedAttempts, lockedUntil, tokenVersion }` | `select:false` |
| status | `active, left, alumni` |
| communicationPrefs: `{ announcements: Boolean }` | opt-out (B4 #8) |

Indexes: `{admissionNo:1}` unique, `{"current.academicYearId":1, "current.classId":1, "current.division":1}`, `{"guardians.email":1}`, `{"guardians.phone":1}`.

### `exams`
`academicYearId, name ("Term 1"), classIds[], resultDate, status (draft|published), publishedAt`.

### `results`
| Field | Notes |
|---|---|
| studentId, examId, academicYearId, classId, division | denormalized for fast filters |
| subjects: `[{ name, maxMarks, marks, grade, remark }]` | |
| totals: `{ total, max, percentage, grade, rank, result }` | |
| status | `draft, published, withheld` |
| document: `{ fileKey, refNo, verifyToken, generatedAt }` | PDF |

Indexes: `{studentId:1, examId:1}` unique, `{examId:1, status:1}`, `{"document.verifyToken":1}` unique sparse, `{"document.refNo":1}` unique sparse.

### `leaving_certificates`
| Field | Notes |
|---|---|
| studentId, academicYearId | |
| serialNo | from counter `lc:<year>`, unique |
| refNo, verifyToken | |
| data: `{ dateOfLeaving, reason, conduct, lastClass, ... }` | snapshot at issue time |
| source | `generated, uploaded` (B1 #11) |
| status | `requested, under_review, approved, issued, rejected, superseded` |
| request: `{ requestedAt, reason, requestedBy }` | online request (B2 #6) |
| copyNo, supersedes (→ LC) | duplicate issue |
| fileKey, issuedAt, approvedBy | |
| history: `[{ status, at, by, note }]` | status tracking |

Indexes: `{studentId:1, createdAt:-1}`, `{serialNo:1}` unique, `{verifyToken:1}` unique, `{status:1}`.

### `download_logs`
`principalId, principalType, documentType (result|lc), documentId, ip, userAgent, createdAt`. TTL optional (e.g. 3 years).

### `counters`
`_id: "lc:2026-27"`, `seq: Number`. Used via `findOneAndUpdate({_id},{$inc:{seq:1}},{upsert:true,new:true})`.

### `import_jobs`
`type (students|results|alumni|guardians)`, `fileKey, status (queued|processing|done|failed)`, `stats {total, inserted, updated, failed}`, `errorReportKey`, `createdBy`.

---

## 4. Alumni (B3)

### `alumni`
| Field | Notes |
|---|---|
| studentId (optional link), name, email (unique), phone | |
| batchYear, lastClass, city, country, profession, organization, linkedin | |
| photoFileId, achievements, bio | |
| privacy: `{ showEmail, showPhone, showCity, inDirectory }` | |
| emailVerified, status (`pending, approved, rejected, blocked`), approvedBy | |
| auth: `{ passwordHash, tokenVersion, failedAttempts, lockedUntil }` | |
| interests: `{ mentorship, donation, volunteering }` | |

Indexes: `{email:1}` unique, `{status:1, batchYear:1}`, `{status:1, city:1}`, `{status:1, profession:1}`, text index on `name, profession, organization, city`.

### `alumni_events` / `event_registrations`
Events: `title, description, startAt, venue, capacity, registrationOpen, coverImage`.
Registrations: `eventId, alumniId, status`, unique `{eventId, alumniId}`.

### `alumni_stories` (spotlight)
`alumniId, title, body, image, featured, status`.

### `alumni_pledges` (donation / mentorship interest)
`alumniId, type (donation|mentorship), message, amountRange, status`.

---

## 5. Communication (B4)

### `email_templates`
`key (unique, e.g. result_published)`, `name, subject, html, text, variables: [String], category (transactional|announcement), isSystem, active`.

### `email_logs`
`to, toType, toId, templateKey, subject, category, campaignId, status (queued|sent|delivered|failed|bounced|complained), providerMessageId, error, attempts, sentAt, meta`.
Indexes: `{status:1, createdAt:-1}`, `{toId:1, createdAt:-1}`, `{campaignId:1, status:1}`, `{providerMessageId:1}`. TTL optional (e.g. 2 years).

### `email_campaigns`
`title, templateKey | {subject, html}, audience: { type (class|division|students|batch|all_alumni|subscribers), filters }, attachments[fileId], status (draft|scheduled|sending|sent|cancelled), scheduledAt, stats {total, sent, failed, bounced}, createdBy`.

### `suppressions`
`email (unique), reason (bounce|complaint|unsubscribe), scope (all|announcement)`.

### `email_threads` (optional two-way)
`replyToken (unique), linkedType (student|appointment), linkedId, messages: [{ direction, from, body, at }]`.

---

## 6. Appointments (B5)

### `appointment_hosts`
| Field | Notes |
|---|---|
| type `person/department`, name, staffUserIds[], email | |
| weeklyHours: `[{ day 0-6, start "09:00", end "13:00" }]` | |
| slotMinutes, bufferMinutes, dailyLimit, minNoticeHours, maxDaysAhead | |
| allowedBookers: `[student, visitor]`, purposes: [String] | |
| meetingMode: `in_person/online/both`, active | |

### `appointment_blocks`
`hostId (null = all hosts / school holiday), startAt, endAt, reason`.
Index: `{hostId:1, startAt:1}`.

### `appointments`
| Field | Notes |
|---|---|
| hostId, startAt, endAt | |
| bookedBy: `{ type (student|visitor|admin), studentId, name, email, phone }` | |
| purpose, message, mode, meetingLink | |
| status | `requested, proposed, approved, rescheduled, cancelled, rejected, completed, no_show` |
| proposedSlot: `{ startAt, endAt }` | admin proposes new time |
| history: `[{ from, to, at, by, note }]` | |
| reminderJobIds: [String] | to cancel/re-schedule |
| internalNotes | |

Indexes:
- `{hostId:1, startAt:1}` **unique, partialFilterExpression `{status: {$in: ["requested","proposed","approved","rescheduled"]}}`** → no double booking.
- `{"bookedBy.studentId":1, startAt:-1}`, `{status:1, startAt:1}`, `{startAt:1}` for calendar view.

---

## 7. Relationships overview

```
academic_years ─┬─< exams ─< results >─ students >─< guardians (embedded)
                │                         │
                └─< leaving_certificates >┘
students ─(optional)─ alumni ─< event_registrations >─ alumni_events
appointment_hosts ─< appointments >─ students | visitors
email_campaigns ─< email_logs >─ (students | alumni | subscribers)
roles ─< staff_users ─< audit_logs, sessions, login_logs
files ←─ referenced by pages, posts, media, people, results, LCs, applications
```

Design choices:
- **Embedded** where data is always read with parent and bounded (guardians, subjects in result, LC history, appointment history).
- **Referenced** where unbounded or queried independently (results, email logs, media, registrations).
- **Denormalized** filter fields in `results` (class, division, year) to avoid joins in admin tables and bulk emails.
