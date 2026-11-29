import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

/**
 * PDF documents with a QR code that links to the public verification page.
 *   const buffer = await renderResultPdf({ school, student, exam, result, refNo, verifyUrl })
 *   const buffer = await renderLcPdf({ school, student, lc, refNo, verifyUrl })
 * Inputs are plain objects (no database access here).
 */

function toBuffer(build) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Producer: 'Lakshya', Creator: 'Lakshya' } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    Promise.resolve(build(doc))
      .then(() => doc.end())
      .catch(reject);
  });
}

function header(doc, school, title) {
  doc.font('Helvetica-Bold').fontSize(18).text(school.name || 'School', { align: 'center' });
  if (school.affiliation) doc.font('Helvetica').fontSize(9).text(school.affiliation, { align: 'center' });
  if (school.address) doc.font('Helvetica').fontSize(9).text(school.address, { align: 'center' });
  doc.moveDown(0.8);
  doc.font('Helvetica-Bold').fontSize(14).text(title, { align: 'center', underline: true });
  doc.moveDown(1);
}

function row(doc, label, value) {
  const y = doc.y;
  doc.font('Helvetica-Bold').fontSize(10).text(label, 50, y, { width: 170 });
  doc.font('Helvetica').fontSize(10).text(value === undefined || value === null || value === '' ? '-' : String(value), 225, y, { width: 320 });
  doc.moveDown(0.4);
}

async function footer(doc, { refNo, verifyUrl, note }) {
  const qr = await QRCode.toBuffer(verifyUrl, { margin: 1, width: 220, errorCorrectionLevel: 'M' });
  const y = doc.page.height - 180;
  doc.image(qr, 50, y, { width: 90 });
  doc.font('Helvetica').fontSize(8)
    .text(`Reference No: ${refNo}`, 150, y + 10)
    .text('Scan the QR code or visit the link below to check that this document is genuine:', 150, y + 24, { width: 390 })
    .fillColor('#1a56db').text(verifyUrl, 150, y + 48, { width: 390, link: verifyUrl })
    .fillColor('black');
  if (note) doc.text(note, 150, y + 72, { width: 390 });
  doc.font('Helvetica-Bold').fontSize(10).text('Principal', doc.page.width - 150, y + 60, { width: 100, align: 'center' });
}

export function renderResultPdf({ school, student, exam, result, refNo, verifyUrl }) {
  return toBuffer(async (doc) => {
    header(doc, school, `${exam.name} - Result (${exam.academicYear})`);
    row(doc, 'Student name', student.name);
    row(doc, 'Admission no.', student.admissionNo);
    row(doc, 'Class', `${result.className}${result.division ? ` - ${result.division}` : ''}`);
    if (result.rollNo) row(doc, 'Roll no.', result.rollNo);
    doc.moveDown(0.8);

    // Subjects table
    const cols = [50, 250, 330, 410, 470];
    const headers = ['Subject', 'Max marks', 'Marks', 'Grade', 'Remark'];
    doc.font('Helvetica-Bold').fontSize(10);
    let y = doc.y;
    headers.forEach((h, i) => doc.text(h, cols[i], y, { width: (cols[i + 1] ?? 545) - cols[i] - 5 }));
    doc.moveTo(50, y + 14).lineTo(545, y + 14).stroke();
    y += 20;
    doc.font('Helvetica').fontSize(10);
    for (const s of result.subjects) {
      const values = [s.name, s.maxMarks ?? '-', s.marks ?? (s.absent ? 'AB' : '-'), s.grade ?? '-', s.remark ?? ''];
      values.forEach((v, i) => doc.text(String(v), cols[i], y, { width: (cols[i + 1] ?? 545) - cols[i] - 5 }));
      y += 18;
      if (y > doc.page.height - 230) {
        doc.addPage();
        y = 60;
      }
    }
    doc.moveTo(50, y).lineTo(545, y).stroke();
    doc.y = y + 10;

    const t = result.totals ?? {};
    if (t.total !== undefined && t.max) row(doc, 'Total', `${t.total} / ${t.max}`);
    if (t.percentage !== undefined && t.percentage !== null) row(doc, 'Percentage', `${t.percentage}%`);
    if (t.grade) row(doc, 'Overall grade', t.grade);
    if (t.rank) row(doc, 'Rank', t.rank);
    if (t.result) row(doc, 'Result', t.result);
    if (result.attendance?.total) row(doc, 'Attendance', `${result.attendance.present} / ${result.attendance.total}`);
    if (result.teacherRemark) row(doc, 'Remark', result.teacherRemark);

    await footer(doc, { refNo, verifyUrl });
  });
}

export function renderLcPdf({ school, student, lc, refNo, verifyUrl }) {
  return toBuffer(async (doc) => {
    header(doc, school, lc.copyNo > 1 ? `Leaving Certificate (Duplicate copy ${lc.copyNo})` : 'Leaving Certificate');
    row(doc, 'Serial no.', lc.serialNo);
    row(doc, 'General register no.', student.grNo);
    row(doc, 'Name of the student', student.name);
    row(doc, 'Date of birth', student.dob);
    row(doc, 'Place of birth', student.placeOfBirth);
    row(doc, 'Nationality', student.nationality);
    row(doc, 'Religion', student.religion);
    row(doc, 'Caste', student.caste);
    row(doc, 'Mother tongue', student.motherTongue);
    row(doc, 'Date of admission', student.admissionDate);
    row(doc, 'Last class studied', lc.data.lastClass);
    row(doc, 'Last exam taken', lc.data.lastExam);
    row(doc, 'Progress', lc.data.progress);
    row(doc, 'Conduct', lc.data.conduct);
    row(doc, 'Date of leaving', lc.data.dateOfLeaving);
    row(doc, 'Reason for leaving', lc.data.reason);
    row(doc, 'Remarks', lc.data.remarks);
    for (const [label, value] of Object.entries(lc.data.extra ?? {})) row(doc, label, value);
    doc.moveDown(1);
    row(doc, 'Date of issue', lc.issuedAt);

    await footer(doc, {
      refNo,
      verifyUrl,
      note: lc.copyNo > 1 ? 'This duplicate replaces all earlier copies of this certificate.' : undefined,
    });
  });
}
