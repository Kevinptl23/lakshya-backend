import env from '../../config/env.js';
import { inTransaction } from '../../config/db.js';
import { LeavingCertificate, Student, SchoolClass, AcademicYear, SequenceCounter, DownloadLog } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';
import { paginationMeta } from '../../core/http.js';
import { escapeRegex } from '../../core/validators.js';
import { enqueue } from '../../lib/queue.js';
import { randomToken } from '../../lib/signing.js';
import { isoDay } from '../../lib/time.js';
import storage from '../../lib/storage.js';
import { sendEmailToMany } from '../communication/email.service.js';
import { generateLcDocument } from './certificates.document.js';

/**
 * Leaving certificate (LC) workflow:
 *
 *   requested (student asked online) ─┐
 *   under_review (created by office) ─┴─ approve ─▶ approved ─ issue ─▶ issued ─ duplicate ─▶ superseded (+ new copy issued)
 *                                      └─ reject ─▶ rejected
 *
 * Issuing gives the next serial number of the academic year inside a transaction (no gaps, no repeats),
 * marks the student as "left", creates the PDF with a QR code and tells the parents.
 */
const OPEN = ['requested', 'under_review', 'approved'];
const fullName = (s) => [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ');

async function lcDTOs(rows) {
  const students = await Student.find({ _id: { $in: rows.map((r) => r.studentId) } }).setOptions({ withDeleted: true }).select('admissionNo firstName middleName lastName').lean();
  const years = await AcademicYear.find({ _id: { $in: rows.map((r) => r.academicYearId) } }).select('label').lean();
  const sById = new Map(students.map((s) => [String(s._id), s]));
  const yById = new Map(years.map((y) => [String(y._id), y.label]));
  return rows.map((r) => {
    const s = sById.get(String(r.studentId));
    return {
      id: r._id,
      student: s ? { id: s._id, admissionNo: s.admissionNo, name: fullName(s) } : null,
      academicYear: yById.get(String(r.academicYearId)) ?? null,
      status: r.status,
      source: r.source,
      serialNo: r.serialNo ?? null,
      refNo: r.refNo ?? null,
      copyNo: r.copyNo,
      supersedes: r.supersedes ?? null,
      data: { ...r.data, dateOfLeaving: isoDay(r.data?.dateOfLeaving) },
      request: r.request?.requestedAt ? { requestedAt: r.request.requestedAt, reason: r.request.reason, byType: r.request.requestedByType } : null,
      approvedAt: r.approvedAt ?? null,
      issuedAt: r.issuedAt ?? null,
      rejectionReason: r.rejectionReason ?? null,
      pdfReady: Boolean(r.fileKey),
      history: (r.history ?? []).map((h) => ({ status: h.status, at: h.at, byType: h.byType, note: h.note ?? null })),
      createdAt: r.createdAt,
    };
  });
}

const one = async (doc) => (await lcDTOs([doc.toObject ? doc.toObject() : doc]))[0];

async function findOrFail(id) {
  const lc = await LeavingCertificate.findById(id);
  if (!lc) throw notFound('Leaving certificate not found');
  return lc;
}

function move(lc, status, ctx, note) {
  lc.status = status;
  lc.history.push({ status, by: ctx.actor.id, byType: ctx.actor.type, note });
  lc.updatedBy = ctx.actor.type === 'staff' ? ctx.actor.id : lc.updatedBy;
}

function assertStatus(lc, allowed, action) {
  if (!allowed.includes(lc.status)) throw conflict(`A certificate that is "${lc.status}" cannot be ${action}`, 'INVALID_TRANSITION');
}

/** Sensible defaults taken from the student record (office can edit them). */
async function defaultData(student) {
  const cls = student.current?.classId ? await SchoolClass.findById(student.current.classId).select('name').lean() : null;
  return { lastClass: cls?.name, dateOfLeaving: new Date(new Date().toISOString().slice(0, 10)), conduct: 'Good' };
}

async function loadStudent(studentId) {
  const student = await Student.findById(studentId).lean();
  if (!student) throw badRequest('Student not found', 'STUDENT_NOT_FOUND');
  return student;
}

async function academicYearFor(student) {
  if (student.current?.academicYearId) return student.current.academicYearId;
  const current = await AcademicYear.findOne({ isCurrent: true }).select('_id').lean();
  if (!current) throw badRequest('Set a current academic year first', 'NO_CURRENT_YEAR');
  return current._id;
}

async function assertNoOpenRequest(studentId) {
  if (await LeavingCertificate.exists({ studentId, status: { $in: OPEN } })) {
    throw conflict('There is already an open leaving certificate request for this student', 'LC_ALREADY_OPEN');
  }
}

// ── Admin ───────────────────────────────────────────────────────────────────
export async function listCertificates({ page, limit, status, studentId, q }) {
  const filter = {};
  if (status) filter.status = status;
  if (studentId) filter.studentId = studentId;
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    const ids = await Student.find({ $or: [{ admissionNo: rx }, { firstName: rx }, { lastName: rx }] }).setOptions({ withDeleted: true }).distinct('_id');
    filter.$or = [{ studentId: { $in: ids } }, { serialNo: rx }];
  }
  const [rows, total] = await Promise.all([
    LeavingCertificate.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    LeavingCertificate.countDocuments(filter),
  ]);
  return { items: await lcDTOs(rows), meta: paginationMeta({ page, limit }, total) };
}

export const getCertificate = async (id) => one(await findOrFail(id));

export async function createCertificate({ studentId, data = {} }, ctx, { file, serialNo } = {}) {
  const student = await loadStudent(studentId);
  await assertNoOpenRequest(student._id);
  if (serialNo && (await LeavingCertificate.exists({ serialNo }))) throw conflict('This serial number is already used', 'SERIAL_TAKEN');

  let fileKey;
  if (file) fileKey = await storage.put(file.buffer, { visibility: 'private', folder: 'certificates', ext: 'pdf', contentType: 'application/pdf' });

  const lc = await LeavingCertificate.create({
    studentId: student._id,
    academicYearId: await academicYearFor(student),
    data: { ...(await defaultData(student)), ...data },
    source: file ? 'uploaded' : 'generated',
    serialNo,
    fileKey,
    status: 'under_review',
    request: { requestedAt: new Date(), requestedBy: ctx.actor.id, requestedByType: 'staff' },
    history: [{ status: 'under_review', by: ctx.actor.id, byType: 'staff', note: file ? 'Scanned certificate uploaded' : 'Created by office' }],
    createdBy: ctx.actor.id,
    updatedBy: ctx.actor.id,
  });
  await audit(ctx, { action: file ? 'lc.upload' : 'lc.create', entity: 'LeavingCertificate', entityId: lc._id, after: lc });
  return one(lc);
}

export async function updateCertificate(id, { data }, ctx) {
  const lc = await findOrFail(id);
  assertStatus(lc, OPEN, 'edited');
  const before = lc.toObject();
  lc.data = { ...before.data, ...data };
  lc.updatedBy = ctx.actor.id;
  if (lc.status === 'requested') move(lc, 'under_review', ctx, 'Details filled by office');
  await lc.save();
  await audit(ctx, { action: 'lc.update', entity: 'LeavingCertificate', entityId: lc._id, before, after: lc });
  return one(lc);
}

export async function approveCertificate(id, { reason } = {}, ctx) {
  const lc = await findOrFail(id);
  assertStatus(lc, ['requested', 'under_review'], 'approved');
  move(lc, 'approved', ctx, reason);
  lc.approvedBy = ctx.actor.id;
  lc.approvedAt = new Date();
  await lc.save();
  await audit(ctx, { action: 'lc.approve', entity: 'LeavingCertificate', entityId: lc._id });
  return one(lc);
}

export async function rejectCertificate(id, { reason }, ctx) {
  const lc = await findOrFail(id);
  assertStatus(lc, OPEN, 'rejected');
  move(lc, 'rejected', ctx, reason);
  lc.rejectionReason = reason;
  await lc.save();
  await audit(ctx, { action: 'lc.reject', entity: 'LeavingCertificate', entityId: lc._id, meta: { reason } });

  const student = await Student.findById(lc.studentId).lean();
  if (student) {
    await sendEmailToMany(student.guardians.map((g) => g.email), {
      templateKey: 'lc_rejected',
      toType: 'guardian',
      toId: student._id,
      data: { studentName: fullName(student), reason },
      idempotencyKey: `lc-rejected:${lc._id}`,
    });
  }
  return one(lc);
}

/** Next serial number of the certificate's academic year, e.g. LC-2026-000014 (inside the transaction). */
async function nextSerial(academicYearId, session) {
  const year = await AcademicYear.findById(academicYearId).select('label').session(session).lean();
  return SequenceCounter.nextFormatted(`lc:${year.label}`, `LC-${year.label.slice(0, 4)}`, { session });
}

export async function issueCertificate(id, ctx) {
  const existing = await findOrFail(id);
  assertStatus(existing, ['approved'], 'issued');

  await inTransaction(async (session) => {
    const lc = await LeavingCertificate.findById(id).session(session);
    assertStatus(lc, ['approved'], 'issued'); // re-check inside the transaction (double click)
    lc.serialNo ??= await nextSerial(lc.academicYearId, session);
    lc.refNo = lc.serialNo;
    lc.verifyToken = randomToken(18);
    lc.issuedAt = new Date();
    move(lc, 'issued', ctx);
    await lc.save({ session });
    await Student.updateOne({ _id: lc.studentId, status: 'active' }, { $set: { status: 'left', leftAt: lc.data?.dateOfLeaving ?? new Date(), updatedBy: ctx.actor.id } }, { session });
  });

  const lc = await findOrFail(id);
  await afterIssue(lc);
  await audit(ctx, { action: 'lc.issue', entity: 'LeavingCertificate', entityId: lc._id, meta: { serialNo: lc.serialNo } });
  return one(lc);
}

async function afterIssue(lc) {
  if (lc.source === 'generated') await enqueue('lc.pdf', { lcId: String(lc._id) }, { jobId: `lc-pdf:${lc._id}` });
  const student = await Student.findById(lc.studentId).setOptions({ withDeleted: true }).lean();
  await sendEmailToMany((student?.guardians ?? []).map((g) => g.email), {
    templateKey: 'lc_ready',
    toType: 'guardian',
    toId: lc.studentId,
    data: { studentName: student ? fullName(student) : '', portalUrl: `${env.PORTAL_URL}/student/certificates` },
    idempotencyKey: `lc-ready:${lc._id}`,
  });
}

/** Lost certificate: a new numbered copy replaces the old one (verification then shows the old one as replaced). */
export async function duplicateCertificate(id, { reason }, ctx) {
  const original = await findOrFail(id);
  assertStatus(original, ['issued'], 'duplicated');

  let copyId;
  await inTransaction(async (session) => {
    const old = await LeavingCertificate.findById(id).session(session);
    assertStatus(old, ['issued'], 'duplicated');
    const copyNo = (old.copyNo ?? 1) + 1;
    const serialNo = `${String(old.serialNo).replace(/-D\d+$/, '')}-D${copyNo}`;
    const [copy] = await LeavingCertificate.create(
      [
        {
          studentId: old.studentId,
          academicYearId: old.academicYearId,
          data: old.toObject().data,
          source: 'generated',
          status: 'issued',
          serialNo,
          refNo: serialNo,
          verifyToken: randomToken(18),
          copyNo,
          supersedes: old._id,
          issuedAt: new Date(),
          approvedBy: ctx.actor.id,
          approvedAt: new Date(),
          request: { requestedAt: new Date(), reason, requestedBy: ctx.actor.id, requestedByType: 'staff' },
          history: [{ status: 'issued', by: ctx.actor.id, byType: 'staff', note: `Duplicate of ${old.serialNo}: ${reason}` }],
          createdBy: ctx.actor.id,
          updatedBy: ctx.actor.id,
        },
      ],
      { session },
    );
    move(old, 'superseded', ctx, `Replaced by duplicate ${serialNo}`);
    await old.save({ session });
    copyId = copy._id;
  });

  const copy = await findOrFail(copyId);
  await afterIssue(copy);
  await audit(ctx, { action: 'lc.duplicate', entity: 'LeavingCertificate', entityId: copy._id, meta: { replaces: id, reason } });
  return one(copy);
}

/** Private download link; creates the PDF first when it is missing. */
async function downloadLink(lc) {
  const fileKey = lc.fileKey ?? (await generateLcDocument({ lcId: lc._id }))?.fileKey;
  if (!fileKey) throw notFound('The certificate PDF is not available yet', 'PDF_NOT_READY');
  return { url: await storage.signedUrl(fileKey, { ttlSeconds: 300, downloadName: `leaving-certificate-${lc.serialNo ?? lc._id}.pdf` }), expiresIn: 300 };
}

export async function adminDownload(id, ctx) {
  const lc = await findOrFail(id);
  if (!lc.fileKey && lc.status !== 'issued') throw badRequest('The PDF is created when the certificate is issued', 'NOT_ISSUED');
  await DownloadLog.create({ principalId: ctx.actor.id, principalType: 'staff', documentType: 'lc', documentId: lc._id, ip: ctx.ip, userAgent: ctx.userAgent });
  return downloadLink(lc);
}

// ── Student portal ──────────────────────────────────────────────────────────
export async function studentCertificates(studentId) {
  const rows = await LeavingCertificate.find({ studentId, status: { $ne: 'superseded' } }).sort({ createdAt: -1 }).lean();
  return (await lcDTOs(rows)).map(({ history, student, ...rest }) => rest);
}

export async function studentRequest(studentId, { reason }, ctx) {
  const student = await loadStudent(studentId);
  await assertNoOpenRequest(student._id);
  const lc = await LeavingCertificate.create({
    studentId: student._id,
    academicYearId: await academicYearFor(student),
    data: await defaultData(student),
    status: 'requested',
    request: { requestedAt: new Date(), reason, requestedBy: student._id, requestedByType: 'student' },
    history: [{ status: 'requested', by: student._id, byType: 'student', note: reason }],
  });
  await audit(ctx, { action: 'lc.request', entity: 'LeavingCertificate', entityId: lc._id });
  return (await studentCertificates(studentId)).find((c) => String(c.id) === String(lc._id));
}

export async function studentDownload(studentId, id, ctx) {
  const lc = await LeavingCertificate.findOne({ _id: id, studentId, status: 'issued' });
  if (!lc) throw notFound('Certificate not found');
  await DownloadLog.create({ principalId: studentId, principalType: 'student', documentType: 'lc', documentId: lc._id, ip: ctx.ip, userAgent: ctx.userAgent });
  return downloadLink(lc);
}
