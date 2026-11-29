import { Job, JobApplication, UploadedFile } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { createCrud } from '../../core/crud.js';
import { badRequest, notFound } from '../../core/errors.js';
import { paginationMeta } from '../../core/http.js';
import { escapeRegex } from '../../core/validators.js';
import { cleanRichText } from '../../lib/html.js';
import { buildWorkbook, safeCell } from '../../lib/excel.js';
import { saveUploadedFile, privateFileUrl } from '../media/file.service.js';
import { sendEmail } from '../communication/email.service.js';

// ── Jobs ────────────────────────────────────────────────────────────────────
export const jobDTO = (j) => ({
  id: j._id,
  title: j.title,
  department: j.department ?? '',
  employmentType: j.employmentType ?? '',
  description: j.description ?? '',
  qualifications: j.qualifications ?? '',
  experience: j.experience ?? '',
  openings: j.openings,
  lastDate: j.lastDate ?? null,
  status: j.status,
  createdAt: j.createdAt,
  updatedAt: j.updatedAt,
});

export const jobs = createCrud({
  Model: Job,
  name: 'job',
  label: 'Job',
  toDTO: jobDTO,
  hooks: {
    beforeSave: (data) => ({
      ...data,
      ...(data.description !== undefined ? { description: cleanRichText(data.description) } : {}),
      ...(data.qualifications !== undefined ? { qualifications: cleanRichText(data.qualifications) } : {}),
    }),
  },
});

export function listJobs({ page, limit, status, q }) {
  const filter = {};
  if (status) filter.status = status;
  if (q) filter.title = new RegExp(escapeRegex(q), 'i');
  return jobs.list({ filter, sort: { createdAt: -1 }, page, limit });
}

/** Jobs visible on the website: open and not past the last date. */
export const openJobsFilter = () => ({
  status: 'open',
  $or: [{ lastDate: null }, { lastDate: { $exists: false } }, { lastDate: { $gte: new Date(new Date().toISOString().slice(0, 10)) } }],
});

// ── Applications ────────────────────────────────────────────────────────────
const applicationDTO = (a, jobsById = new Map()) => ({
  id: a._id,
  job: jobsById.get(String(a.jobId)) ?? { id: a.jobId },
  name: a.name,
  email: a.email,
  phone: a.phone,
  experience: a.experience ?? '',
  currentOrganization: a.currentOrganization ?? '',
  coverLetter: a.coverLetter ?? '',
  status: a.status,
  notes: a.notes ?? '',
  createdAt: a.createdAt,
});

async function jobsMap(ids) {
  const list = await Job.find({ _id: { $in: ids } }).setOptions({ withDeleted: true }).select('title').lean();
  return new Map(list.map((j) => [String(j._id), { id: j._id, title: j.title }]));
}

function applicationFilter({ jobId, status, q }) {
  const filter = {};
  if (jobId) filter.jobId = jobId;
  if (status) filter.status = status;
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: rx }, { email: rx }, { phone: rx }];
  }
  return filter;
}

export async function listApplications({ page, limit, ...query }) {
  const filter = applicationFilter(query);
  const [rows, total] = await Promise.all([
    JobApplication.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    JobApplication.countDocuments(filter),
  ]);
  const byId = await jobsMap(rows.map((r) => r.jobId));
  return { items: rows.map((r) => applicationDTO(r, byId)), meta: paginationMeta({ page, limit }, total) };
}

async function findApplication(id) {
  const app = await JobApplication.findById(id);
  if (!app) throw notFound('Application not found');
  return app;
}

export async function getApplication(id) {
  const app = await findApplication(id);
  return applicationDTO(app.toObject(), await jobsMap([app.jobId]));
}

export async function updateApplication(id, data, ctx) {
  const app = await findApplication(id);
  const before = app.toObject();
  app.set({ ...data, updatedBy: ctx.actor.id });
  await app.save();
  await audit(ctx, { action: 'job_application.update', entity: 'JobApplication', entityId: app._id, before, after: app });
  return getApplication(id);
}

export async function deleteApplication(id, ctx) {
  const app = await findApplication(id);
  await app.softDelete(ctx.actor.id);
  await audit(ctx, { action: 'job_application.delete', entity: 'JobApplication', entityId: app._id });
}

/** Short-lived download link for the CV (private file). */
export async function resumeUrl(id, ctx) {
  const app = await findApplication(id);
  const file = await UploadedFile.findById(app.resumeFileId).lean();
  if (!file) throw notFound('The CV file is missing');
  await audit(ctx, { action: 'job_application.download_cv', entity: 'JobApplication', entityId: app._id });
  return privateFileUrl(file, `CV-${app.name}.${file.mime === 'application/pdf' ? 'pdf' : 'docx'}`);
}

export async function exportApplications(query) {
  const rows = await JobApplication.find(applicationFilter(query)).sort({ createdAt: -1 }).limit(50000).lean();
  const byId = await jobsMap([...new Set(rows.map((r) => String(r.jobId)))]);
  return buildWorkbook([
    {
      name: 'Applications',
      columns: [
        { header: 'Date', key: 'date', width: 20 },
        { header: 'Job', key: 'job', width: 30 },
        { header: 'Name', key: 'name', width: 25 },
        { header: 'Email', key: 'email', width: 30 },
        { header: 'Phone', key: 'phone' },
        { header: 'Experience', key: 'experience' },
        { header: 'Current organization', key: 'org', width: 25 },
        { header: 'Status', key: 'status' },
        { header: 'Notes', key: 'notes', width: 40 },
      ],
      rows: rows.map((r) => ({
        date: r.createdAt,
        job: safeCell(byId.get(String(r.jobId))?.title ?? ''),
        name: safeCell(r.name),
        email: safeCell(r.email),
        phone: safeCell(r.phone),
        experience: safeCell(r.experience ?? ''),
        org: safeCell(r.currentOrganization ?? ''),
        status: r.status,
        notes: safeCell(r.notes ?? ''),
      })),
    },
  ]);
}

// ── Public: apply for a job ─────────────────────────────────────────────────
export async function applyForJob(jobId, data, resume, ctx) {
  const job = await Job.findOne({ _id: jobId, ...openJobsFilter() }).lean();
  if (!job) throw notFound('This job is not open for applications', 'JOB_CLOSED');
  if (!resume) throw badRequest('Please attach your CV (PDF or Word)', 'FILE_REQUIRED');

  const already = await JobApplication.exists({ jobId, email: data.email });
  if (already) throw badRequest('You have already applied for this job', 'ALREADY_APPLIED');

  const file = await saveUploadedFile(resume, { visibility: 'private', folder: 'careers', uploadedBy: { type: 'visitor' } });
  const app = await JobApplication.create({ ...data, jobId, resumeFileId: file._id, ip: ctx.ip });
  await UploadedFile.updateOne({ _id: file._id }, { $set: { ownerType: 'JobApplication', ownerId: app._id } });

  await sendEmail({
    to: data.email,
    templateKey: 'job_application_received',
    toType: 'other',
    data: { name: data.name, jobTitle: job.title },
    idempotencyKey: `job-application:${app._id}`,
  });
  return { id: app._id, message: 'Thank you! Your application has been received.' };
}
