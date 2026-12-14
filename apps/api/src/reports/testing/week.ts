import type { AdjustmentLog } from '../../shared/model/adjustment-log.js';
import { recordIdOf, type AttendanceRecord } from '../../shared/model/attendance.js';
import type { Employee } from '../../shared/model/employee.js';
import type { AttendanceRules } from '../../shared/ports/attendance-rules.js';
import type { ReportDataset } from '../../shared/ports/reports.js';
import { parseLocalDate, type IsoWeek } from '../../shared/time.js';
import type { WeeklyInput } from '../input.js';
import { ctxAt, makeDataset, makeRecord, makeRequest, PEOPLE, punch, world } from './fixtures.js';
import { makeEmployee, SHIFTS, unitOf } from '../../shared/testing/fixtures.js';
import { SHIFT, scriptedDay, scriptedRules } from './scripted-rules.js';

/** Tuần W50 2026 (thứ 2 12/07 đến thứ 6 12/11), `now` thứ 6 18:15 giờ VN. */
export const WEEK: IsoWeek = { year: 2026, week: 50 };
export const WEEK_NOW = '2026-12-11T11:15:00Z';

const id = (p: keyof typeof PEOPLE) => PEOPLE[p].personnelId;
const DAYS = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'] as const;
const d = parseLocalDate;

/**
 * Kịch bản của tuần:
 * - Đặng Minh Chương (Head Mountain): thứ 2 muộn không ân hạn (thiếu 20 phút), thứ 4 về sớm 30 phút.
 * - Vũ Thị Bích: thứ 2 nghỉ P ca sáng.
 * - Hồ Quang Nam: thứ 4 ca sáng thiếu dữ liệu.
 * - Phan Gia Khánh: thứ 3 muộn không ân hạn (thiếu 10 phút), thứ 5 về sớm 15 phút.
 * Tổng: thiếu hụt 75 phút, 2 lượt muộn, 2 lượt về sớm.
 */
export function weekRules(): AttendanceRules {
  return scriptedRules((input) => {
    const p = input.employee.personnelId;
    const day = input.workDate;
    if (p === id('chi') && day === d('2026-12-07')) {
      return scriptedDay({ ...SHIFT.late, violations: ['LATE_NOT_GRACED'] }, SHIFT.onTime, { shortfall: 20 });
    }
    if (p === id('chi') && day === d('2026-12-09')) {
      return scriptedDay(SHIFT.onTime, { ...SHIFT.onTime, earlyMinutes: 30, violations: ['EARLY_LEAVE'] }, { shortfall: 30 });
    }
    if (p === id('binh') && day === d('2026-12-07')) return scriptedDay(SHIFT.leaveP, SHIFT.onTime);
    if (p === id('an') && day === d('2026-12-09')) return scriptedDay(SHIFT.absent, SHIFT.onTime);
    if (p === id('dung') && day === d('2026-12-08')) {
      return scriptedDay({ ...SHIFT.late, violations: ['LATE_NOT_GRACED'] }, SHIFT.onTime, { shortfall: 10 });
    }
    if (p === id('dung') && day === d('2026-12-10')) {
      return scriptedDay(SHIFT.onTime, { ...SHIFT.onTime, earlyMinutes: 15, violations: ['EARLY_LEAVE'] }, { shortfall: 15 });
    }
    return undefined;
  });
}

const log = (over: Partial<AdjustmentLog>): AdjustmentLog => ({
  id: 'LOG',
  at: new Date('2026-12-09T04:00:00Z'),
  actor: id('giang'),
  subject: id('an'),
  source: 'ADMIN_PROXY',
  recordId: recordIdOf(d('2026-12-09'), id('an')),
  field: 'InMorning',
  oldValue: null,
  newValue: '08:00',
  reason: 'Họp khách hàng',
  ...over,
});

/**
 * `transfer`: Khánh (Ocean) ở Unit Mountain thứ 2–3 rồi về Ocean (ghi trong `record.unit`).
 */
export function weekDataset(opts: { transfer?: boolean } = {}): ReportDataset {
  const base = world();
  const records = [
    makeRecord(id('chi'), DAYS[0], { inMorning: punch(DAYS[0], '08:20') }),
    makeRecord(id('dung'), DAYS[1], {
      inMorning: punch(DAYS[1], '08:30'),
      unit: unitOf(opts.transfer ? 'Mountain' : 'Ocean'),
    }),
    ...(opts.transfer
      ? [
          makeRecord(id('dung'), DAYS[0], { unit: unitOf('Mountain') }),
          makeRecord(id('dung'), DAYS[2], { unit: unitOf('Ocean') }),
          makeRecord(id('dung'), DAYS[3], { unit: unitOf('Ocean') }),
          makeRecord(id('dung'), DAYS[4], { unit: unitOf('Ocean') }),
        ]
      : []),
  ];
  const requests = [
    makeRequest({ personnelId: id('an'), type: 'LATE_GRACE', workDate: d(DAYS[1]), status: 'ACCEPTED', approver: id('giang') }),
    makeRequest({ personnelId: id('binh'), type: 'MISSING_PUNCH', workDate: d(DAYS[1]), status: 'REJECTED', approver: id('chi') }),
    makeRequest({ personnelId: id('chi'), type: 'NO_LOGWORK', shift: null, workDate: d(DAYS[2]), approver: id('giang') }),
    makeRequest({ personnelId: id('dung'), type: 'MISSING_PUNCH', shift: 'AFTERNOON', workDate: d(DAYS[3]), approver: id('em') }),
  ];
  return makeDataset({
    employees: [
      ...base.employees,
      makeEmployee({ personnelId: 'TNM901', fullName: 'Lê Vân Nhi', unit: unitOf('Mountain'), startDate: d('2026-12-09') }),
      makeEmployee({ personnelId: 'TNM902', fullName: 'Bùi Tiến Dũng', unit: unitOf('Ocean'), active: false, endDate: d('2026-12-10') }),
    ],
    records,
    requests,
    logs: [
      log({ id: 'a' }),
      log({ id: 'b', field: 'OutMorning' }),
      log({ id: 'c', field: 'InAfternoon' }),
      log({ id: 'd', recordId: recordIdOf(d('2026-12-08'), id('binh')), subject: id('binh') }),
      log({ id: 'e', actor: id('em'), recordId: recordIdOf(d('2026-12-10'), id('dung')), subject: id('dung') }),
      // Ngoài tuần: không tính.
      log({ id: 'g', at: new Date('2026-12-14T04:00:00Z'), recordId: recordIdOf(d('2026-12-14'), id('an')) }),
    ],
  });
}

/**
 * Mỗi người phải chấm công có bản ghi In sáng 08:00 và In chiều 13:30 cho mọi ngày trong `dates`,
 * để On-time Rate có mẫu số. `late(personnelId, date)` true thì cả hai mốc In trễ 30 phút.
 */
export function punchRecords(
  employees: Employee[],
  dates: string[],
  late: (personnelId: string, date: string) => boolean = () => false,
): AttendanceRecord[] {
  return employees
    .filter((e) => e.attendanceRequired)
    .flatMap((e) =>
      dates.map((date) => {
        const l = late(e.personnelId, date);
        return makeRecord(e.personnelId, date, {
          unit: e.unit,
          inMorning: punch(date, l ? '08:30' : '08:00'),
          inAfternoon: punch(date, l ? '14:00' : '13:30'),
        });
      }),
    );
}

export function weeklyInput(over: Partial<WeeklyInput> = {}): WeeklyInput {
  return {
    audience: { role: 'Admin' },
    dataset: weekDataset(),
    ctx: ctxAt(WEEK_NOW),
    rules: weekRules(),
    shifts: SHIFTS,
    week: WEEK,
    ...over,
  };
}
