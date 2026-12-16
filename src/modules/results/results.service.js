import env from '../../config/env.js';
import { Exam, Result, Student, AcademicYear, SchoolClass, DownloadLog } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';
import { paginationMeta } from '../../core/http.js';
import { escapeRegex } from '../../core/validators.js';
import { enqueue } from '../../lib/queue.js';
import storage from '../../lib/storage.js';
import { sendEmailToMany } from '../communication/email.service.js';
import { generateResultDocument, discardResultPdf } from './results.document.js';
import { computeTotals } from './results.totals.js';

// ── Exams ───────────────────────────────────────────────────────────────────
async function examDTOs(exams) {
  const [years, classes, counts] = await Promise.all([
    AcademicYear.find({ _id: { $in: exams.map((e) => e.academicYearId) } }).select('label').lean(),
    SchoolClass.find({ _id: { $in: exams.flatMap((e) => e.classIds) } }).select('name').lean(),
    Result.aggregate([{ $match: { examId: { $in: exams.map((e) => e._id) } } }, { $group: { _id: { examId: '$examId', status: '$status' }, n: { $sum: 1 } } }]),
  ]);
  const yearById = new Map(years.map((y) => [String(y._id), y.label]));
  const classById = new Map(classes.map((c) => [String(c._id), c.name]));
  const stats = new Map();
  for (const c of counts) {
    const key = String(c._id.examId);
    stats.set(key, { ...(stats.get(key) ?? { draft: 0, published: 0, withheld: 0 }), [c._id.status]: c.n });
  }
  return exams.map((e) => ({
    id: e._id,
    name: e.name,
    academicYear: { id: e.academicYearId, label: yearById.get(String(e.academicYearId)) ?? null },
    classes: e.classIds.map((id) => ({ id, name: classById.get(String(id)) ?? null })),
    resultDate: e.resultDate ?? null,
    status: e.status,
    publishedAt: e.publishedAt ?? null,
    results: stats.get(String(e._id)) ?? { draft: 0, published: 0, withheld: 0 },
    createdAt: e.createdAt,
  }));
}

async function findExam(id) {
  const exam = await Exam.findById(id);
  if (!exam) throw notFound('Exam not found');
  return exam;
}

async function assertExamRefs({ academicYearId, classIds }) {
  if (academicYearId && !(await AcademicYear.exists({ _id: academicYearId }))) throw badRequest('Academic year not found', 'YEAR_NOT_FOUND');
  if (classIds && (await SchoolClass.countDocuments({ _id: { $in: classIds } })) !== new Set(classIds.map(String)).size) {
    throw badRequest('One of the classes does not exist', 'CLASS_NOT_FOUND');
  }
}

export async function listExams({ page, limit, academicYearId, status }) {
  const filter = {};
  if (academicYearId) filter.academicYearId = academicYearId;
  if (status) filter.status = status;
  const [rows, total] = await Promise.all([
    Exam.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Exam.countDocuments(filter),
  ]);
  return { items: await examDTOs(rows), meta: paginationMeta({ page, limit }, total) };
}

export const getExam = async (id) => (await examDTOs([(await findExam(id)).toObject()]))[0];

export async function createExam(data, ctx) {
  await assertExamRefs(data);
  if (await Exam.exists({ academicYearId: data.academicYearId, name: data.name }).setOptions({ withDeleted: true })) {
    throw conflict(`"${data.name}" already exists in this academic year`, 'EXAM_EXISTS');
  }
  const exam = await Exam.create({ ...data, createdBy: ctx.actor.id, updatedBy: ctx.actor.id });
  await audit(ctx, { action: 'exam.create', entity: 'Exam', entityId: exam._id, after: exam });
  return getExam(exam._id);
}

export async function updateExam(id, data, ctx) {
  const exam = await findExam(id);
  await assertExamRefs(data);
  if (data.academicYearId && String(data.academicYearId) !== String(exam.academicYearId) && (await Result.exists({ examId: exam._id }))) {
    throw conflict('Results are already entered; the academic year cannot change', 'EXAM_HAS_RESULTS');
  }
  const before = exam.toObject();
  exam.set({ ...data, updatedBy: ctx.actor.id });
  await exam.save();
  await audit(ctx, { action: 'exam.update', entity: 'Exam', entityId: exam._id, before, after: exam });
  return getExam(exam._id);
}

export async function deleteExam(id, ctx) {
  const exam = await findExam(id);
  if (await Result.exists({ examId: exam._id, status: { $ne: 'draft' } })) {
    throw conflict('Published results cannot be deleted. Unpublish the exam first.', 'EXAM_PUBLISHED');
  }
  await Result.deleteMany({ examId: exam._id, status: 'draft' });
  await exam.softDelete(ctx.actor.id);
  await audit(ctx, { action: 'exam.delete', entity: 'Exam', entityId: exam._id, before: exam });
}

// ── Publish / unpublish ─────────────────────────────────────────────────────
export async function publishExam(id, { notify }, ctx) {
  const exam = await findExam(id);
  const drafts = await Result.countDocuments({ examId: exam._id, status: 'draft' });
  if (!drafts && exam.status !== 'published') throw badRequest('There are no results to publish. Import them first.', 'NO_RESULTS');

  const now = new Date();
  const { modifiedCount } = await Result.updateMany({ examId: exam._id, status: 'draft' }, { $set: { status: 'published', publishedAt: now, updatedBy: ctx.actor.id } });
  exam.set({ status: 'published', publishedAt: now, publishedBy: ctx.actor.id, updatedBy: ctx.actor.id });
  await exam.save();

  // PDFs and parent emails are prepared in the background.
  await enqueue('results.published', { examId: String(exam._id), notify, publishedAt: now.toISOString() }, { jobId: `results-published:${exam._id}:${now.valueOf()}` });
  await audit(ctx, { action: 'exam.publish', entity: 'Exam', entityId: exam._id, meta: { published: modifiedCount, notify } });
  return { ...(await getExam(exam._id)), justPublished: modifiedCount };
}

/** Job "results.published": one PDF job per result, then one email per family. */
export async function afterResultsPublished({ examId, notify, publishedAt }) {
  const exam = await Exam.findById(examId).lean();
  if (!exam) return;
  const results = Result.find({ examId, status: 'published', publishedAt: new Date(publishedAt) }).select('_id studentId').lean().cursor();
  for await (const result of results) {
    await enqueue('results.pdf', { resultId: String(result._id) }, { jobId: `result-pdf:${result._id}` });
    if (!notify) continue;
    const student = await Student.findById(result.studentId).select('firstName lastName guardians communicationPrefs').lean();
    if (!student) continue;
    await sendEmailToMany(
      (student.guardians ?? []).map((g) => g.email),
      {
        templateKey: 'result_published',
        toType: 'guardian',
        toId: student._id,
        data: { studentName: [student.firstName, student.lastName].filter(Boolean).join(' '), examName: exam.name, portalUrl: `${env.PORTAL_URL}/student/results` },
        idempotencyKey: `result-published:${result._id}`,
        meta: { resultId: result._id },
      },
    );
  }
}

export async function unpublishExam(id, ctx) {
  const exam = await findExam(id);
  if (exam.status !== 'published') throw badRequest('This exam is not published', 'NOT_PUBLISHED');
  const { modifiedCount } = await Result.updateMany({ examId: exam._id, status: 'published' }, { $set: { status: 'draft', updatedBy: ctx.actor.id } });
  exam.set({ status: 'draft', updatedBy: ctx.actor.id });
  await exam.save();
  await audit(ctx, { action: 'exam.unpublish', entity: 'Exam', entityId: exam._id, meta: { unpublished: modifiedCount } });
  return getExam(exam._id);
}

// ── Results (admin) ─────────────────────────────────────────────────────────
async function resultDTOs(rows) {
  const [students, exams, classes] = await Promise.all([
    Student.find({ _id: { $in: rows.map((r) => r.studentId) } }).setOptions({ withDeleted: true }).select('admissionNo firstName middleName lastName').lean(),
    Exam.find({ _id: { $in: rows.map((r) => r.examId) } }).setOptions({ withDeleted: true }).select('name').lean(),
    SchoolClass.find({ _id: { $in: rows.map((r) => r.classId) } }).select('name').lean(),
  ]);
  const map = (list) => new Map(list.map((x) => [String(x._id), x]));
  const [s, e, c] = [map(students), map(exams), map(classes)];
  return rows.map((r) => {
    const st = s.get(String(r.studentId));
    return {
      id: r._id,
      student: st ? { id: st._id, admissionNo: st.admissionNo, name: [st.firstName, st.middleName, st.lastName].filter(Boolean).join(' ') } : null,
      exam: { id: r.examId, name: e.get(String(r.examId))?.name ?? null },
      class: { id: r.classId, name: c.get(String(r.classId))?.name ?? null },
      division: r.division ?? null,
      subjects: r.subjects,
      totals: r.totals ?? {},
      attendance: r.attendance ?? null,
      teacherRemark: r.teacherRemark ?? null,
      status: r.status,
      publishedAt: r.publishedAt ?? null,
      refNo: r.document?.refNo ?? null,
      pdfReady: Boolean(r.document?.fileKey),
    };
  });
}

export async function listResults({ page, limit, examId, classId, division, status, q }) {
  const filter = {};
  if (examId) filter.examId = examId;
  if (classId) filter.classId = classId;
  if (division) filter.division = division;
  if (status) filter.status = status;
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.studentId = { $in: await Student.find({ $or: [{ admissionNo: rx }, { firstName: rx }, { lastName: rx }] }).distinct('_id') };
  }
  const [rows, total] = await Promise.all([
    Result.find(filter).sort({ classId: 1, division: 1, 'totals.rank': 1, _id: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    Result.countDocuments(filter),
  ]);
  return { items: await resultDTOs(rows), meta: paginationMeta({ page, limit }, total) };
}

async function findResult(id) {
  const result = await Result.findById(id);
  if (!result) throw notFound('Result not found');
  return result;
}

export const getResult = async (id) => (await resultDTOs([(await findResult(id)).toObject()]))[0];

export async function updateResult(id, data, ctx) {
  const result = await findResult(id);
  if (data.status === 'published') {
    const exam = await Exam.findById(result.examId).select('status').lean();
    if (exam?.status !== 'published') throw badRequest('Publish the exam to publish results', 'EXAM_NOT_PUBLISHED');
  }
  const before = result.toObject();
  const { totals, ...rest } = data;
  result.set({ ...rest, updatedBy: ctx.actor.id });
  // Totals = marks-based numbers recalculated from the subjects + grade/rank/result typed by staff
  result.totals = { ...(before.totals ?? {}), ...(data.subjects ? computeTotals(data.subjects) : {}), ...(totals ?? {}) };
  if (data.status === 'published' && !result.publishedAt) result.publishedAt = new Date();
  await result.save();

  // Changed marks → the PDF is out of date
  if (data.subjects || totals || data.attendance || data.teacherRemark !== undefined) {
    await discardResultPdf(result);
    if (result.status === 'published') await enqueue('results.pdf', { resultId: String(result._id) }, { jobId: `result-pdf:${result._id}:${Date.now()}` });
  }
  await audit(ctx, { action: 'result.update', entity: 'Result', entityId: result._id, before, after: result });
  return getResult(id);
}

// ── Student portal ──────────────────────────────────────────────────────────
export async function studentResults(studentId, { academicYearId } = {}) {
  const filter = { studentId, status: 'published' };
  if (academicYearId) filter.academicYearId = academicYearId;
  const rows = await Result.find(filter).sort({ publishedAt: -1 }).lean();
  const years = new Map((await AcademicYear.find({ _id: { $in: rows.map((r) => r.academicYearId) } }).select('label').lean()).map((y) => [String(y._id), y.label]));
  return (await resultDTOs(rows)).map((r, i) => ({ ...r, academicYear: years.get(String(rows[i].academicYearId)) ?? null, student: undefined }));
}

/** Signed download link for the student's own published result (every download is logged). */
export async function studentResultDownload(studentId, resultId, ctx) {
  const result = await Result.findOne({ _id: resultId, studentId, status: 'published' }).lean();
  if (!result) throw notFound('Result not found');
  const document = result.document?.fileKey ? result.document : await generateResultDocument({ resultId });
  await DownloadLog.create({ principalId: studentId, principalType: 'student', documentType: 'result', documentId: result._id, ip: ctx.ip, userAgent: ctx.userAgent });
  return { url: await storage.signedUrl(document.fileKey, { ttlSeconds: 300, downloadName: `result-${document.refNo}.pdf` }), expiresIn: 300, refNo: document.refNo };
}

/** Staff download (any status, generates the PDF when the result is published). */
export async function adminResultDownload(id, ctx) {
  const result = await findResult(id);
  if (result.status !== 'published') throw badRequest('A PDF is made only for published results', 'NOT_PUBLISHED');
  const document = result.document?.fileKey ? result.document : await generateResultDocument({ resultId: id });
  await DownloadLog.create({ principalId: ctx.actor.id, principalType: 'staff', documentType: 'result', documentId: result._id, ip: ctx.ip, userAgent: ctx.userAgent });
  return { url: await storage.signedUrl(document.fileKey, { ttlSeconds: 300, downloadName: `result-${document.refNo}.pdf` }), expiresIn: 300 };
}
