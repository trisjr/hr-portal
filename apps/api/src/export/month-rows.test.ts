import { expect, test } from 'vitest';
import type { AdjustmentLog } from '../shared/model/adjustment-log.js';
import { parseLocalDate as d } from '../shared/time.js';
import { makeRecord, makeRequest, PEOPLE, punch, world } from '../reports/testing/fixtures.js';
import { makeEmployee, SHIFTS, unitOf } from '../shared/testing/fixtures.js';
import { SHIFT, scriptedDay, scriptedRules } from '../reports/testing/scripted-rules.js';
import type { AttendanceRules, DayInput } from '../shared/ports/attendance-rules.js';
import type { ReportDataset } from '../shared/ports/reports.js';
import { buildMonthRows, type MonthRowsInput } from './month-rows.js';

const DEC = { year: 2026, month: 12 };
const AFTER_MONTH = new Date('2027-01-04T03:30:00Z');
const GO_LIVE = d('2026-12-07');
const id = (p: keyof typeof PEOPLE) => PEOPLE[p].personnelId;

function dataset(): ReportDataset {
  const ds = world();
  ds.employees.push(
    makeEmployee({ personnelId: 'TNM902', fullName: 'Bùi Tiến Dũng', unit: unitOf('Ocean'), active: false, endDate: d('2026-12-15') }),
    makeEmployee({ personnelId: 'TNM903', fullName: 'Nghỉ từ tháng trước', unit: unitOf('Ocean'), active: false, endDate: d('2026-11-30') }),
    makeEmployee({ personnelId: 'TNM904', fullName: 'Thiếu ngày nghỉ', unit: unitOf('Ocean'), active: false, endDate: null }),
  );
  return ds;
}

function input(over: Partial<MonthRowsInput> = {}, resolve?: (i: DayInput) => ReturnType<typeof scriptedDay> | undefined): MonthRowsInput {
  const rules: AttendanceRules = scriptedRules(resolve);
  return { dataset: dataset(), month: DEC, now: AFTER_MONTH, rules, shifts: SHIFTS, goLiveDate: GO_LIVE, ...over };
}

const detailOf = (rows: ReturnType<typeof buildMonthRows>, personnelId: string) =>
  rows.detail.find((r) => r.personnelId === personnelId)!;
const summaryOf = (rows: ReturnType<typeof buildMonthRows>, personnelId: string) =>
  rows.summary.find((r) => r.personnelId === personnelId)!;

test('monthRows: tháng 12/2026 gồm đúng người còn hạn và sắp theo Unit, PersonnelID', () => {
  const rows = buildMonthRows(input());
  expect(rows.summary.map((r) => r.personnelId)).toEqual([
    id('an'),
    id('binh'),
    id('chi'),
    id('dung'),
    id('em'),
    'TNM902', // nghỉ việc 15/12 vẫn có dòng
    id('giang'), // không có Unit xuống cuối
  ]);
  expect(rows.detail.map((r) => r.personnelId)).toEqual(rows.summary.map((r) => r.personnelId));
  // CEO (AttendanceRequired = Không), người nghỉ từ 30/11 và người Active = Không thiếu EndDate không có dòng.
  for (const absent of [id('hoa'), 'TNM903', 'TNM904']) {
    expect(rows.summary.map((r) => r.personnelId)).not.toContain(absent);
  }
  expect(rows.daysInMonth).toBe(31);
});

test('monthRows: nửa ngày phép ra 0.5 P và 0.5 X', () => {
  const rules = (i: DayInput) =>
    i.employee.personnelId === id('binh') && i.workDate === d('2026-12-08')
      ? scriptedDay(SHIFT.leaveP, SHIFT.onTime)
      : undefined;
  const rows = buildMonthRows(input({}, rules));
  const cells = detailOf(rows, id('binh')).cells;
  expect([cells['08-S']?.code, cells['08-C']?.code]).toEqual(['P', 'X']);
  const s = summaryOf(rows, id('binh'));
  expect(s.p).toBe(0.5);
  // 19 ngày làm việc từ go-live, 1 ca nghỉ phép.
  expect(s.x).toBe(18.5);
});

test('monthRows: KL chỉ đếm nghỉ KL thật, công bị trừ nằm cột riêng và chỉ tính một lần', () => {
  const rules = (i: DayInput) => {
    if (i.employee.personnelId === id('chi') && ['2026-12-08', '2026-12-09', '2026-12-10'].includes(i.workDate)) {
      const shortfall = i.workDate === '2026-12-09' ? 50 : 40;
      return scriptedDay(SHIFT.onTime, SHIFT.onTime, { shortfall });
    }
    if (i.employee.personnelId === id('giang') && i.workDate === d('2026-12-14')) {
      return scriptedDay(SHIFT.leaveKl);
    }
    return undefined;
  };
  const rows = buildMonthRows(input({}, rules));
  const chi = summaryOf(rows, id('chi'));
  // Σ shortfall 130 phút: scriptedRules.monthlyDeduction(130) = 0.25, tính đúng một lần.
  expect(chi.shortfallMinutes).toBe(130);
  expect(chi.deduction).toBe(0.25);
  expect(chi.kl).toBe(0);
  expect(chi.totalWork).toBe(19);
  expect(chi.x).toBe(19);
  const giang = summaryOf(rows, id('giang'));
  expect(giang.kl).toBe(1);
  expect(giang.deduction).toBe(0);
  expect(giang.totalWork).toBe(18);
});

test('monthRows: ngày trước GoLiveDate và ngoài StartDate–EndDate ghi —', () => {
  const rows = buildMonthRows(input());
  const an = detailOf(rows, id('an')).cells;
  expect([an['04-S']?.code, an['04-C']?.code]).toEqual(['—', '—']);
  expect(an['07-S']?.code).toBe('X');
  const leaver = detailOf(rows, 'TNM902').cells;
  expect(leaver['15-S']?.code).toBe('X');
  expect([leaver['16-S']?.code, leaver['16-C']?.code]).toEqual(['—', '—']);
  // `—` khác ô trống: trước go-live không có công, và không là `Ro`.
  expect(summaryOf(rows, id('an')).ro).toBe(0);
});

test('monthRows: cuối tuần trước GoLiveDate ghi — và vẫn đánh dấu weekend', () => {
  // GoLiveDate là Thứ 2 2026-12-07, nên 05/12 (thứ 7) và 06/12 (chủ nhật) nằm trước go-live.
  const rows = buildMonthRows(input());
  const an = detailOf(rows, id('an')).cells;
  expect(an['05-S']).toEqual({ code: '—', weekend: true });
  expect(an['05-C']).toEqual({ code: '—', weekend: true });
  expect(an['06-S']).toEqual({ code: '—', weekend: true });
  expect(an['06-C']).toEqual({ code: '—', weekend: true });
  // Cuối tuần đầu tiên từ go-live trở đi vẫn trống.
  expect(an['12-S']?.code).toBeNull();
  expect(summaryOf(rows, id('an')).ro).toBe(0);
});

test('monthRows: cuối tuần trống và đánh dấu weekend; ngày chưa tới trống; ca mở hôm nay ghi Chờ', () => {
  // Thứ 5 2026-12-10, 18:00 giờ VN.
  const now = new Date('2026-12-10T11:00:00Z');
  const rules = (i: DayInput) =>
    i.employee.personnelId === id('dung') && i.workDate === d('2026-12-10')
      ? scriptedDay(SHIFT.onTime, SHIFT.open)
      : undefined;
  const rows = buildMonthRows(input({ now }, rules));
  const an = detailOf(rows, id('an')).cells;
  expect(an['12-S']).toEqual({ code: null, weekend: true }); // thứ 7
  expect(an['13-C']).toEqual({ code: null, weekend: true }); // chủ nhật
  expect(an['14-S']).toEqual({ code: null, weekend: false }); // thứ 2 chưa tới
  expect(an['10-C']?.code).toBe('X');
  const dung = detailOf(rows, id('dung')).cells;
  expect([dung['10-S']?.code, dung['10-C']?.code]).toEqual(['X', 'Pending']);
  expect(rows.pendingShifts).toEqual([{ person: PEOPLE.dung.fullName, date: d('2026-12-10'), shift: 'AFTERNOON' }]);
});

test('monthRows: ca LATE_GRACE chờ ghi Pending và liệt kê trong pendingShifts', () => {
  const rules = (i: DayInput) =>
    i.employee.personnelId === id('an') && i.workDate === d('2026-12-09')
      ? scriptedDay(SHIFT.lateWaiting, SHIFT.onTime)
      : undefined;
  const rows = buildMonthRows(input({}, rules));
  expect(detailOf(rows, id('an')).cells['09-S']?.code).toBe('Pending');
  expect(rows.pendingShifts).toEqual([{ person: PEOPLE.an.fullName, date: d('2026-12-09'), shift: 'MORNING' }]);
  // Ca Chờ không tính là X cũng không là Ro.
  const s = summaryOf(rows, id('an'));
  expect([s.x, s.ro]).toEqual([18.5, 0]);
});

test('monthRows: số lần đi muộn, số ca làm bù', () => {
  const ds = dataset();
  ds.records = [
    makeRecord(id('dung'), '2026-12-09', { inMorning: punch('2026-12-09', '08:30'), inAfternoon: punch('2026-12-09', '13:50') }),
    makeRecord(id('dung'), '2026-12-10', { inMorning: punch('2026-12-10', '08:10') }),
  ];
  const rules = (i: DayInput) =>
    i.employee.personnelId === id('dung') && i.workDate === d('2026-12-09')
      ? scriptedDay(SHIFT.late, SHIFT.late, { compensated: true })
      : undefined;
  const s = summaryOf(buildMonthRows(input({ dataset: ds }, rules)), id('dung'));
  expect(s.lateCount).toBe(2);
  expect(s.compensatedCount).toBe(1);
});

test('monthRows: mốc cuối tuần không tính là đi muộn', () => {
  const ds = dataset();
  // Thứ 7 12/12: In 09:00 ghi vào `inMorning` (muộn hơn 08:15 nếu bị hiểu là ca sáng).
  ds.records = [
    makeRecord(id('an'), '2026-12-12', { inMorning: punch('2026-12-12', '09:00'), outAfternoon: punch('2026-12-12', '15:00') }),
  ];
  const rows = buildMonthRows(input({ dataset: ds }));
  expect(summaryOf(rows, id('an')).lateCount).toBe(0);
});

test('monthRows: log lọc theo ngày của recordId', () => {
  const ds = dataset();
  const log = (id: string, recordId: string, at: string): AdjustmentLog => ({
    id,
    at: new Date(at),
    actor: PEOPLE.giang.personnelId,
    subject: PEOPLE.an.personnelId,
    source: 'ADMIN_PROXY',
    recordId,
    field: 'InMorning',
    oldValue: null,
    newValue: '08:00',
    reason: 'x',
  });
  ds.logs = [
    log('late-approval', 'ATT-20261231-TNM001', '2027-01-03T04:00:00Z'), // sửa sang tháng sau: vẫn có
    log('next-month', 'ATT-20270102-TNM001', '2027-01-03T04:00:00Z'), // bản ghi của tháng sau: không
    log('in-month', 'ATT-20261205-TNM001', '2026-12-05T04:00:00Z'),
    log('malformed', 'khong-dung-dang', '2026-12-05T04:00:00Z'),
  ];
  const rows = buildMonthRows(input({ dataset: ds }));
  expect(rows.logs.map((l) => l.id)).toEqual(['in-month', 'late-approval']);
});

test('monthRows: đơn lọc theo workDate trong tháng', () => {
  const ds = dataset();
  ds.requests = [
    makeRequest({ personnelId: id('an'), workDate: d('2026-11-30') }),
    makeRequest({ personnelId: id('an'), workDate: d('2026-12-01') }),
    makeRequest({ personnelId: id('an'), workDate: d('2026-12-31') }),
    makeRequest({ personnelId: id('an'), workDate: d('2027-01-01') }),
  ];
  expect(buildMonthRows(input({ dataset: ds })).requests.map((r) => r.workDate)).toEqual([
    d('2026-12-01'),
    d('2026-12-31'),
  ]);
});

test('monthRows: tháng 28 ngày có 28 cặp cột', () => {
  const rows = buildMonthRows(input({ month: { year: 2027, month: 2 }, now: new Date('2027-03-02T03:00:00Z') }));
  expect(rows.daysInMonth).toBe(28);
  const keys = Object.keys(rows.detail[0]!.cells);
  expect(keys).toHaveLength(56);
  expect(keys).toContain('28-C');
  expect(keys).not.toContain('29-S');
});
