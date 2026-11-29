import ExcelJS from 'exceljs';
import { badRequest } from '../core/errors.js';

/**
 * Excel helpers for imports and exports.
 *
 * Import: readRows(buffer) → [{ rowNumber, values: { 'Admission No': 'A1', ... } }]
 *   Header names are matched case/space-insensitively by the callers via normalizeHeader().
 * Export: await buildWorkbook([{ name, columns: [{ header, key, width }], rows }]) → Buffer
 */
export const MAX_IMPORT_ROWS = 5000;

export const normalizeHeader = (h) => String(h ?? '').trim().toLowerCase().replace(/[^a-z0-9()]+/g, ' ').trim();

function cellValue(cell) {
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if ('result' in v) return v.result ?? ''; // formula
    if ('text' in v) return String(v.text); // hyperlink
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text).join('');
  }
  return typeof v === 'string' ? v.trim() : v;
}

export async function readRows(buffer, { maxRows = MAX_IMPORT_ROWS } = {}) {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch {
    throw badRequest('Could not read the Excel file. Save it as .xlsx and try again.', 'INVALID_EXCEL');
  }
  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount < 2) throw badRequest('The sheet is empty', 'EMPTY_IMPORT');
  if (sheet.rowCount - 1 > maxRows) throw badRequest(`Import at most ${maxRows} rows at a time`, 'IMPORT_TOO_LARGE');

  const headers = [];
  sheet.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => {
    headers[col] = String(cellValue(cell)).trim();
  });

  const rows = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const values = {};
    let hasValue = false;
    headers.forEach((header, col) => {
      if (!header) return;
      const v = cellValue(row.getCell(col));
      if (v !== '') hasValue = true;
      values[header] = v;
    });
    if (hasValue) rows.push({ rowNumber, values });
  });
  return { headers: headers.filter(Boolean), rows };
}

export async function buildWorkbook(sheets) {
  const workbook = new ExcelJS.Workbook();
  workbook.created = new Date();
  for (const { name, columns, rows } of sheets) {
    const sheet = workbook.addWorksheet(name.slice(0, 31));
    sheet.columns = columns.map((c) => ({ width: 18, ...c }));
    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    for (const row of rows) sheet.addRow(row);
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/**
 * Dates typed by school staff come in many forms. Returns a Date at UTC midnight, or null.
 * Accepts real Excel dates, "2014-05-20", "20-05-2014", "20/05/2014" and "20.05.2014" (day first, as in India).
 */
export function parseExcelDate(value) {
  if (value instanceof Date && !Number.isNaN(value.valueOf())) {
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  }
  const text = String(value ?? '').trim();
  let y;
  let m;
  let d;
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) [, y, m, d] = match.map(Number);
  match = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (match) [, d, m, y] = match.map(Number);
  if (!y) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date : null; // rejects 31-02-2014
}

/** Excel treats "=", "+", "-", "@" at the start of a cell as a formula: neutralise user text. */
export const safeCell = (v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

/** Send a workbook as a download. */
export function sendExcel(res, buffer, filename) {
  res.set({
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Cache-Control': 'private, no-store',
  });
  res.attachment(filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
  return res.send(buffer);
}
