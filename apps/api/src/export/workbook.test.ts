import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import { expect, test } from 'vitest';
import type { AdjustmentLog } from '../shared/model/adjustment-log.js';
import type { DayInput } from '../shared/ports/attendance-rules.js';
import { parseLocalDate as d } from '../shared/time.js';
import { makeRequest, PEOPLE, world } from '../reports/testing/fixtures.js';
import { makeEmployee, SHIFTS, unitOf } from '../shared/testing/fixtures.js';
import { SHIFT, scriptedDay, scriptedRules } from '../reports/testing/scripted-rules.js';
import {
  detailColumns,
  LOG_COLUMNS,
  PENDING_BLOCK,
  REQUEST_COLUMNS,
  SHEET_NAMES,
  SUMMARY_COLUMNS,
  type MonthRows,
} from './columns.js';
import { buildMonthRows } from './month-rows.js';
import { writeWorkbook } from './workbook.js';

const DEC = { year: 2026, month: 12 };
const id = (p: keyof typeof PEOPLE) => PEOPLE[p].personnelId;

const log = (logId: string, recordId: string): AdjustmentLog => ({
  id: logId,
  at: new Date('2026-12-09T04:00:00Z'),
  actor: id('giang'),
  subject: id('an'),
  source: 'ADMIN_PROXY',
  recordId,
  field: 'InMorning',
  oldValue: null,
  newValue: '08:00',
  reason: 'Họp khách hàng',
});

function sampleRows(swapWorkdays: string[] = []): MonthRows {
  const dataset = world();
  dataset.swapWorkdays = swapWorkdays.map((date, i) => ({ id: `SW-${i + 1}`, date: d(date), name: 'Làm bù' }));
  dataset.employees.push(makeEmployee({ personnelId: 'TNM902', fullName: 'Bùi Tiến Dũng', unit: unitOf('Ocean') }));
  dataset.logs = [
    log('a', 'ATT-20261209-TNM001'),
    log('b', 'ATT-20261210-TNM002'),
    log('c', 'ATT-20270105-TNM001'), // tháng sau, không có
  ];
  dataset.requests = [
    makeRequest({ personnelId: id('an'), workDate: d('2026-12-09') }),
    makeRequest({ personnelId: id('binh'), type: 'NO_LOGWORK', shift: null, workDate: d('2026-12-10') }),
  ];
  const resolve = (i: DayInput) => {
    const p = i.employee.personnelId;
    if (p === id('binh') && i.workDate === d('2026-12-08')) return scriptedDay(SHIFT.leaveP, SHIFT.onTime);
    if (p === id('an') && i.workDate === d('2026-12-09')) return scriptedDay(SHIFT.lateWaiting, SHIFT.onTime);
    if (p === id('chi')) return i.workDate === d('2026-12-10') ? scriptedDay(SHIFT.onTime, SHIFT.onTime, { shortfall: 130 }) : undefined;
    return undefined;
  };
  return buildMonthRows({
    dataset,
    month: DEC,
    now: new Date('2027-01-04T03:30:00Z'),
    rules: scriptedRules(resolve),
    shifts: SHIFTS,
    goLiveDate: d('2026-12-07'),
  });
}

async function read(rows: MonthRows): Promise<ExcelJS.Workbook> {
  const bytes = await writeWorkbook(rows, DEC);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(bytes) as unknown as ExcelJS.Buffer);
  return workbook;
}

function columnOf(headers: string[], header: string): number {
  const index = headers.indexOf(header);
  if (index < 0) throw new Error(`Không có cột ${header}`);
  return index + 1;
}

test('workbook: đọc lại đủ 3 sheet đúng tên', async () => {
  const workbook = await read(sampleRows());
  expect(workbook.worksheets.map((w) => w.name)).toEqual([
    'Attendance_Summary',
    'Monthly_Detail',
    'Adjustment_Log',
  ]);
  expect(workbook.worksheets.map((w) => w.name)).toEqual(Object.values(SHEET_NAMES));
});

test('workbook: số dòng Attendance_Summary bằng số người cộng dòng tiêu đề và khối Pending Shifts', async () => {
  const rows = sampleRows();
  const sheet = (await read(rows)).getWorksheet(SHEET_NAMES.summary)!;
  // 1 tiêu đề + người + 1 dòng trống + tên khối + tiêu đề khối + các ca chờ.
  expect(sheet.rowCount).toBe(1 + rows.summary.length + 3 + rows.pendingShifts.length);
  expect(rows.pendingShifts).toHaveLength(1);
  const titleRow = 1 + rows.summary.length + 2;
  expect(sheet.getCell(titleRow, 1).value).toBe(PENDING_BLOCK.title);
  expect(sheet.getCell(titleRow + 2, 1).value).toBe(PEOPLE.an.fullName);
  expect(sheet.getCell(titleRow + 2, 2).value).toBe('09/12/2026');
  expect(sheet.getCell(titleRow + 2, 3).value).toBe('Morning');
});

test('workbook: mỗi ô Monthly_Detail có đúng một mã', async () => {
  const rows = sampleRows();
  const sheet = (await read(rows)).getWorksheet(SHEET_NAMES.detail)!;
  const allowed = new Set(['X', 'P', 'Ô', 'KL', 'L', 'Ro', 'Pending', '—']);
  const dayColumns = detailColumns(rows.daysInMonth).length;
  expect(sheet.rowCount).toBe(1 + rows.detail.length);
  let filled = 0;
  for (let r = 2; r <= sheet.rowCount; r++) {
    for (let c = 4; c <= dayColumns; c++) {
      const value = sheet.getCell(r, c).value;
      if (value === null || value === undefined) continue;
      filled += 1;
      expect(typeof value).toBe('string');
      expect(allowed.has(value as string)).toBe(true);
      expect(value).not.toMatch(/[+]|0\.5/);
    }
  }
  expect(filled).toBeGreaterThan(0);
});

test('workbook: ngày trước GoLiveDate ghi —', async () => {
  const rows = sampleRows();
  const sheet = (await read(rows)).getWorksheet(SHEET_NAMES.detail)!;
  const headers = detailColumns(rows.daysInMonth).map((c) => c.header);
  const anRow = 2 + rows.detail.findIndex((r) => r.personnelId === id('an'));
  expect(sheet.getCell(anRow, columnOf(headers, '04 AM')).value).toBe('—');
  expect(sheet.getCell(anRow, columnOf(headers, '04 PM')).value).toBe('—');
  expect(sheet.getCell(anRow, columnOf(headers, '07 AM')).value).toBe('X');
  // Cuối tuần trước go-live cũng ghi — (và tô xám); cuối tuần từ go-live trở đi để trống.
  expect(sheet.getCell(anRow, columnOf(headers, '05 AM')).value).toBe('—');
  expect(sheet.getCell(anRow, columnOf(headers, '06 PM')).value).toBe('—');
  expect(sheet.getCell(anRow, columnOf(headers, '05 AM')).fill).toMatchObject({ type: 'pattern', fgColor: { argb: 'FFE7E6E6' } });
  expect(sheet.getCell(anRow, columnOf(headers, '12 AM')).value).toBeNull();
});

test('workbook: ô Pending có nền vàng, ô cuối tuần có nền xám', async () => {
  const rows = sampleRows();
  const sheet = (await read(rows)).getWorksheet(SHEET_NAMES.detail)!;
  const headers = detailColumns(rows.daysInMonth).map((c) => c.header);
  const anRow = 2 + rows.detail.findIndex((r) => r.personnelId === id('an'));
  const waiting = sheet.getCell(anRow, columnOf(headers, '09 AM'));
  expect(waiting.value).toBe('Pending');
  expect(waiting.fill).toMatchObject({ type: 'pattern', fgColor: { argb: 'FFFFF2CC' } });
  const weekend = sheet.getCell(anRow, columnOf(headers, '12 AM'));
  expect(weekend.fill).toMatchObject({ type: 'pattern', fgColor: { argb: 'FFE7E6E6' } });
  const normal = sheet.getCell(anRow, columnOf(headers, '08 AM'));
  expect(normal.fill).toMatchObject({ type: 'pattern', pattern: 'none' });
});

test('workbook: Ngày làm thay Thứ 7 12/12 có mã ca, không tô xám, tính vào công; Chủ nhật 13/12 vẫn tô xám', async () => {
  const rows = sampleRows(['2026-12-12']);
  const workbook = await read(rows);
  const sheet = workbook.getWorksheet(SHEET_NAMES.detail)!;
  const headers = detailColumns(rows.daysInMonth).map((c) => c.header);
  const anRow = 2 + rows.detail.findIndex((r) => r.personnelId === id('an'));
  for (const header of ['12 AM', '12 PM']) {
    expect(sheet.getCell(anRow, columnOf(headers, header)).value).toBe('X');
    expect(sheet.getCell(anRow, columnOf(headers, header)).fill).toMatchObject({ type: 'pattern', pattern: 'none' });
  }
  expect(sheet.getCell(anRow, columnOf(headers, '13 AM')).value).toBeNull();
  expect(sheet.getCell(anRow, columnOf(headers, '13 AM')).fill).toMatchObject({ type: 'pattern', fgColor: { argb: 'FFE7E6E6' } });
  // Không có Ngày làm thay Bình được 18.5 công (test dưới); thêm Thứ 7 làm đủ hai ca là 19.5.
  const summary = workbook.getWorksheet(SHEET_NAMES.summary)!;
  const binhRow = 2 + rows.summary.findIndex((r) => r.personnelId === id('binh'));
  expect(summary.getCell(binhRow, columnOf(SUMMARY_COLUMNS.map((c) => c.header), 'Total Actual Work')).value).toBe(19.5);
});

test('workbook: ô mẫu Attendance_Summary', async () => {
  const rows = sampleRows();
  const sheet = (await read(rows)).getWorksheet(SHEET_NAMES.summary)!;
  const headers = SUMMARY_COLUMNS.map((c) => c.header);
  const binh = rows.summary.find((r) => r.personnelId === id('binh'))!;
  const row = 2 + rows.summary.indexOf(binh);
  expect(sheet.getCell(row, columnOf(headers, 'P')).value).toBe(0.5);
  expect(sheet.getCell(row, columnOf(headers, 'X')).value).toBe(binh.x);
  expect(sheet.getCell(row, columnOf(headers, 'Total Actual Work')).value).toBe(18.5);
  expect(sheet.getCell(row, columnOf(headers, 'P')).numFmt).toBe('0.0');
  const chi = rows.summary.find((r) => r.personnelId === id('chi'))!;
  const chiRow = 2 + rows.summary.indexOf(chi);
  expect(sheet.getCell(chiRow, columnOf(headers, 'Deducted Work')).value).toBe(chi.deduction);
  expect(chi.deduction).toBe(0.25);
  expect(sheet.getCell(chiRow, columnOf(headers, 'Monthly Shortfall (min)')).value).toBe(130);
  expect(sheet.getCell(row, columnOf(headers, 'Full Name')).value).toBe(PEOPLE.binh.fullName);
  // Số công là số, không phải chuỗi.
  expect(typeof sheet.getCell(row, columnOf(headers, 'X')).value).toBe('number');
});

test('workbook: Nhat_Ky_Dieu_Chinh có đủ dòng log và dòng đơn của tháng', async () => {
  const rows = sampleRows();
  expect(rows.logs).toHaveLength(2);
  expect(rows.requests).toHaveLength(2);
  const sheet = (await read(rows)).getWorksheet(SHEET_NAMES.log)!;
  // tiêu đề + log + dòng trống + tiêu đề + đơn
  expect(sheet.rowCount).toBe(1 + 2 + 1 + 1 + 2);
  expect(sheet.getCell(1, 1).value).toBe(LOG_COLUMNS[0]!.header);
  expect(sheet.getCell(2, 5).value).toBe('ATT-20261209-TNM001');
  expect(sheet.getCell(4, 1).value).toBeNull();
  expect(sheet.getCell(5, 1).value).toBe(REQUEST_COLUMNS[0]!.header);
  expect(sheet.getCell(6, 1).value).toBe(rows.requests[0]!.requestId);
});

test('workbook: giá trị cũ/mới của log Status hiện nhãn tiếng Anh, kể cả quyết định ca vắng (#222)', async () => {
  const rows = sampleRows();
  const status = (oldValue: string, newValue: string): AdjustmentLog => ({
    ...log('s', 'REQ-20261209-TNM001-ABSENT_SHIFT-MORNING'),
    source: 'ADMIN_DECISION',
    field: 'Status',
    oldValue,
    newValue,
    reason: null,
  });
  rows.logs = [
    status('OPEN', 'ACCEPTED (P, FULL_DAY, RULE_BREACH)'),
    status('ACCEPTED (KL)', 'CANCELLED'),
    status('PENDING', 'ACCEPTED (Ro)'),
    log('p', 'ATT-20261209-TNM001'),
  ];
  const sheet = (await read(rows)).getWorksheet(SHEET_NAMES.log)!;
  expect([2, 3, 4, 5].map((r) => [sheet.getCell(r, 7).text, sheet.getCell(r, 8).text])).toEqual([
    ['Open', 'Accepted (P, full day, time-rule breach)'],
    ['Accepted (KL)', 'Checked in'],
    ['Pending', 'Accepted (Ro)'],
    ['', '08:00'],
  ]);
});

test('workbook: workbook.ts không khai báo lại tiêu đề cột nào', () => {
  const source = readFileSync(new URL('./workbook.ts', import.meta.url), 'utf8');
  for (const column of [...SUMMARY_COLUMNS, ...LOG_COLUMNS, ...REQUEST_COLUMNS]) {
    if (column.header.length > 3) expect(source).not.toContain(`'${column.header}'`);
  }
});
