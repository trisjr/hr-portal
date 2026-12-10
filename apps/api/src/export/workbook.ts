import ExcelJS from 'exceljs';
import { SHIFT_LABELS } from '../bot/labels.js';
import { formatDate } from '../reports/format.js';
import type { MonthRef } from '../reports/weeks.js';
import {
  detailColumns,
  LOG_COLUMNS,
  PENDING_BLOCK,
  REQUEST_COLUMNS,
  SHEET_NAMES,
  SUMMARY_COLUMNS,
  type ColumnDef,
  type MonthRows,
} from './columns.js';

/** Ô `PENDING` (chữ `Pending`): vàng. Ô cuối tuần: xám. */
const FILL_PENDING = 'FFFFF2CC';
const FILL_WEEKEND = 'FFE7E6E6';
const FILL_HEADER = 'FFD9E1F2';

function solid(argb: string): ExcelJS.Fill {
  return { type: 'pattern', pattern: 'solid', fgColor: { argb } };
}

/** Ghi hàng tiêu đề của một khối. */
function writeHeader<Row>(sheet: ExcelJS.Worksheet, rowNumber: number, columns: ColumnDef<Row>[]): void {
  const row = sheet.getRow(rowNumber);
  columns.forEach((column, i) => {
    const cell = row.getCell(i + 1);
    cell.value = column.header;
    cell.font = { bold: true };
    cell.fill = solid(FILL_HEADER);
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });
}

/** Ghi các dòng dữ liệu của một khối; trả về số hàng đã ghi. */
function writeRows<Row>(
  sheet: ExcelJS.Worksheet,
  firstRow: number,
  columns: ColumnDef<Row>[],
  rows: Row[],
): number {
  rows.forEach((data, r) => {
    const row = sheet.getRow(firstRow + r);
    columns.forEach((column, i) => {
      const value = column.value(data);
      if (value === null) return;
      const cell = row.getCell(i + 1);
      cell.value = value;
      if (column.numFmt !== undefined) cell.numFmt = column.numFmt;
    });
  });
  return rows.length;
}

/** Độ rộng cột theo cột rộng nhất của các khối dùng chung sheet. */
function applyWidths(sheet: ExcelJS.Worksheet, blocks: { width: number }[][]): void {
  const count = Math.max(...blocks.map((b) => b.length));
  for (let i = 0; i < count; i++) {
    sheet.getColumn(i + 1).width = Math.max(...blocks.map((b) => b[i]?.width ?? 0));
  }
}

/**
 * Ghi file bảng công tháng (design 12): `Tong_Hop_Cong`, `Chi_Tiet_Thang`, `Nhat_Ky_Dieu_Chinh`.
 * Tên và thứ tự cột lấy từ `columns.ts`.
 */
export async function writeWorkbook(rows: MonthRows, month: MonthRef): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.title = `Timesheet ${String(month.month).padStart(2, '0')}/${month.year}`;

  // Sheet 1: mỗi người một dòng, số công ở dạng số; cuối sheet là khối "Ca chờ xử lý".
  const summary = workbook.addWorksheet(SHEET_NAMES.summary);
  applyWidths(summary, [SUMMARY_COLUMNS]);
  writeHeader(summary, 1, SUMMARY_COLUMNS);
  let next = 2 + writeRows(summary, 2, SUMMARY_COLUMNS, rows.summary);
  next += 1; // dòng trống
  summary.getCell(next, 1).value = PENDING_BLOCK.title;
  summary.getCell(next, 1).font = { bold: true };
  next += 1;
  PENDING_BLOCK.headers.forEach((header, i) => {
    const cell = summary.getCell(next, i + 1);
    cell.value = header;
    cell.font = { bold: true };
  });
  next += 1;
  rows.pendingShifts.forEach((p, r) => {
    summary.getCell(next + r, 1).value = p.person;
    summary.getCell(next + r, 2).value = formatDate(p.date);
    summary.getCell(next + r, 3).value = SHIFT_LABELS[p.shift];
    summary.getCell(next + r, 1).fill = solid(FILL_PENDING);
    summary.getCell(next + r, 2).fill = solid(FILL_PENDING);
    summary.getCell(next + r, 3).fill = solid(FILL_PENDING);
  });
  summary.views = [{ state: 'frozen', xSplit: 3, ySplit: 1 }];

  // Sheet 2: mỗi ô đúng một mã. Ô `PENDING` nền vàng, ô cuối tuần nền xám, `—` giữ nguyên chữ.
  const detailCols = detailColumns(rows.daysInMonth);
  const detail = workbook.addWorksheet(SHEET_NAMES.detail);
  applyWidths(detail, [detailCols]);
  writeHeader(detail, 1, detailCols);
  rows.detail.forEach((person, r) => {
    const row = detail.getRow(2 + r);
    detailCols.forEach((column, i) => {
      const cell = row.getCell(i + 1);
      const value = column.value(person);
      if (value !== null) cell.value = value;
      const excel = person.cells[column.key];
      if (excel === undefined) return;
      cell.alignment = { horizontal: 'center' };
      if (excel.weekend) cell.fill = solid(FILL_WEEKEND);
      else if (excel.code === 'Pending') cell.fill = solid(FILL_PENDING);
    });
  });
  detail.views = [{ state: 'frozen', xSplit: 3, ySplit: 1 }];

  // Sheet 3: nhật ký điều chỉnh rồi một dòng trống rồi đơn từ, mỗi khối có tiêu đề cột.
  const log = workbook.addWorksheet(SHEET_NAMES.log);
  applyWidths(log, [LOG_COLUMNS, REQUEST_COLUMNS]);
  writeHeader(log, 1, LOG_COLUMNS);
  let logNext = 2 + writeRows(log, 2, LOG_COLUMNS, rows.logs);
  logNext += 1;
  writeHeader(log, logNext, REQUEST_COLUMNS);
  writeRows(log, logNext + 1, REQUEST_COLUMNS, rows.requests);

  // `writeBuffer` trả về Buffer của Node (kiểu khai báo là ArrayBuffer): đổi sang Uint8Array.
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}
