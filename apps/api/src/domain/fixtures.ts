/** Dữ liệu mẫu cho test của `src/domain/`. Chỉ file test import. */
import {
  recordIdOf,
  type AttendanceRecord,
  type LogworkStatus,
  type ShiftName,
} from '../shared/model/attendance.js';
import type { Employee } from '../shared/model/employee.js';
import type { Leave, LeaveHalf, LeaveType } from '../shared/model/leave.js';
import { requestIdOf, type HrRequest, type RequestStatus, type RequestType } from '../shared/model/request.js';
import { workCalendar } from '../shared/calendar.js';
import type { DayInput, ShiftConfig } from '../shared/ports/attendance-rules.js';
import { addDays, instantAt, parseLocalDate, parseLocalTime, type LocalDate } from '../shared/time.js';

export const d = parseLocalDate;
export const t = parseLocalTime;

/** Thứ 3. */
export const D = d('2026-12-08');
export const GO_LIVE = d('2026-12-07');
export const PID = 'TNM001';

export const SHIFTS: ShiftConfig = {
  morning: { start: t('08:00'), end: t('12:00') },
  afternoon: { start: t('13:30'), end: t('17:30') },
  onTimeWindowMinutes: 15,
  checkInOpensBeforeMinutes: 15,
};

/** `HH:MM` hoặc `HH:MM:SS` giờ VN của ngày `date`. */
export function at(date: LocalDate | string, time: string): Date {
  const [hh, mm, ss] = time.split(':');
  const base = instantAt(d(date), t(`${hh}:${mm}`));
  return new Date(base.getTime() + Number(ss ?? 0) * 1000);
}

export function employee(overrides: Partial<Employee> = {}): Employee {
  return {
    id: '1',
    personnelId: PID,
    fullName: 'Nguyễn Văn A',
    email: 'a@tenomad.vn',
    unit: { id: 'UNIT-Mountain', name: 'Mountain' },
    role: 'Member',
    attendanceRequired: true,
    logworkRequired: true,
    active: true,
    startDate: d('2026-01-01'),
    endDate: null,
    unitHistory: null,
    shortName: null,
    clickUpSyncEnabled: false,
    ...overrides,
  };
}

export interface Punches {
  in1?: string;
  out1?: string;
  in2?: string;
  out2?: string;
  logworkStatus?: LogworkStatus | null;
  date?: LocalDate;
}

/** Bản ghi sạch: mọi trường dẫn xuất ở giá trị mặc định. Mốc giờ là giờ VN của `date` (mặc định `D`). */
export function record(p: Punches = {}, overrides: Partial<AttendanceRecord> = {}): AttendanceRecord {
  const date = p.date ?? D;
  const punch = (time: string | undefined) => (time === undefined ? null : at(date, time));
  return {
    recordId: recordIdOf(date, PID),
    workDate: date,
    personnelId: PID,
    fullName: 'Nguyễn Văn A',
    unit: { id: 'UNIT-Mountain', name: 'Mountain' },
    inMorning: punch(p.in1),
    outMorning: punch(p.out1),
    inAfternoon: punch(p.in2),
    outAfternoon: punch(p.out2),
    shift1Status: null,
    shift2Status: null,
    dailyCode: null,
    lateMinutes: 0,
    earlyMinutes: 0,
    shortfallMinutes: 0,
    isCompensated: false,
    logworkStatus: p.logworkStatus === undefined ? 'LOGGED' : p.logworkStatus,
    clickUpTasks: null,
    sourceAudit: ['SELF'],
    flags: [],
    punchOrigins: {},
    punchNotes: {},
    ...overrides,
  };
}

/** Ngày đủ 4 mốc đúng giờ, có thể đè từng mốc. */
export function fullDay(p: Punches = {}, overrides: Partial<AttendanceRecord> = {}): AttendanceRecord {
  return record({ in1: '08:00', out1: '12:00', in2: '13:30', out2: '17:30', ...p }, overrides);
}

export function leave(half: LeaveHalf, type: LeaveType, date: LocalDate = D): Leave {
  return { id: `L-${date}-${half}-${type}`, personnelId: PID, date, type, half };
}

export interface RequestOptions {
  shift?: ShiftName | null;
  workDate?: LocalDate;
  createdAt?: Date;
  decidedAt?: Date | null;
  reason?: string;
  requestId?: string;
}

export function request(type: RequestType, status: RequestStatus, o: RequestOptions = {}): HrRequest {
  const workDate = o.workDate ?? D;
  const shift = o.shift === undefined ? (type === 'LATE_GRACE' || type === 'MISSING_PUNCH' ? 'MORNING' : null) : o.shift;
  return {
    requestId: o.requestId ?? requestIdOf(type, workDate, PID, shift),
    type,
    personnelId: PID,
    workDate,
    shift,
    reason: o.reason ?? 'Kẹt xe',
    note: null,
    status,
    approver: 'TNM900',
    decidedBy: status === 'ACCEPTED' || status === 'REJECTED' ? 'TNM900' : null,
    decidedAt: o.decidedAt ?? null,
    submitDeadline: null,
    createdAt: o.createdAt ?? at(workDate, '08:30'),
    version: 0,
    absence: null,
  };
}

/** Mặc định: ngày `D`, `now` = 09:00 ngày D+1 (mọi ca đã đóng). */
export function dayInput(overrides: Partial<DayInput> = {}): DayInput {
  const workDate = overrides.workDate ?? D;
  return {
    now: at(addDays(workDate, 1), '09:00'),
    workDate,
    goLiveDate: GO_LIVE,
    employee: employee(),
    record: null,
    leaves: [],
    calendar: workCalendar([]),
    requests: [],
    shifts: SHIFTS,
    ...overrides,
  };
}

const graced = (shift: ShiftName, status: RequestStatus = 'ACCEPTED') => request('LATE_GRACE', status, { shift });

/**
 * Bảng kịch bản dùng chung cho các test bất biến (R11, R33). Mỗi kịch bản là một `DayInput`
 * phủ một nhánh của `evaluateDay`: muộn, sớm, ân hạn, làm bù, thiếu mốc, nghỉ, lễ, cuối tuần, ngoài phạm vi.
 */
export const SCENARIOS: Array<[string, DayInput]> = [
  ['đủ 4 mốc đúng giờ', dayInput({ record: fullDay() })],
  ['muộn 20 về sớm 30', dayInput({ record: fullDay({ in1: '08:20', out2: '17:00' }) })],
  ['ân hạn bù đủ', dayInput({ record: fullDay({ in1: '08:20', out2: '17:50' }), requests: [graced('MORNING')] })],
  ['ân hạn bù thiếu', dayInput({ record: fullDay({ in1: '08:20', out2: '17:47' }), requests: [graced('MORNING')] })],
  [
    'sáng ân hạn, chiều muộn 16',
    dayInput({ record: fullDay({ in1: '08:20', in2: '13:46', out2: '17:50' }), requests: [graced('MORNING')] }),
  ],
  [
    'ân hạn và về sớm',
    dayInput({ record: fullDay({ in1: '08:20', out2: '17:00' }), requests: [graced('MORNING')] }),
  ],
  [
    'ân hạn hai ca',
    dayInput({
      record: fullDay({ in1: '08:20', in2: '13:50', out1: '11:50', out2: '18:00' }),
      requests: [graced('MORNING'), graced('AFTERNOON')],
    }),
  ],
  [
    'ân hạn đang chờ',
    dayInput({ record: fullDay({ in1: '08:20', out2: '17:50' }), requests: [graced('MORNING', 'OPEN')] }),
  ],
  [
    'ân hạn bị từ chối',
    dayInput({ record: fullDay({ in1: '08:25', out2: '18:30' }), requests: [graced('MORNING', 'REJECTED')] }),
  ],
  ['muộn 40 không đơn', dayInput({ record: fullDay({ in1: '08:40', out2: '18:30' }) })],
  [
    'tin đơn đã duyệt dù muộn 35',
    dayInput({ record: fullDay({ in1: '08:35', out2: '17:30' }), requests: [graced('MORNING')] }),
  ],
  [
    'ân hạn, nghỉ chiều, bù tới 12:20',
    dayInput({
      record: record({ in1: '08:20', out1: '12:20' }),
      leaves: [leave('AFTERNOON', 'P')],
      requests: [graced('MORNING')],
    }),
  ],
  [
    'ân hạn nhưng ca thành Ro',
    dayInput({
      record: record({ in1: '08:20', in2: '13:30', out2: '17:50' }),
      requests: [graced('MORNING')],
      now: at('2026-12-09', '10:00'),
    }),
  ],
  [
    'muộn rồi Ro, chiều về sớm',
    dayInput({ record: record({ in1: '08:20', in2: '13:30', out2: '17:00' }), now: at('2026-12-09', '10:00') }),
  ],
  ['thiếu Out sáng, Ro', dayInput({ record: record({ in1: '08:30', in2: '13:30', out2: '17:30' }) })],
  [
    'Out sớm hơn In',
    dayInput({ record: fullDay({ in2: '14:00', out2: '13:40' }), now: at('2026-12-09', '10:00') }),
  ],
  ['ca đang mở', dayInput({ record: record({ in1: '08:20' }), now: at(D, '10:00') })],
  ['không có bản ghi, qua hạn', dayInput({ now: at('2026-12-09', '10:00') })],
  [
    'nghỉ sáng, chiều muộn',
    dayInput({ record: record({ in2: '13:50', out2: '17:30' }), leaves: [leave('MORNING', 'KL')] }),
  ],
  ['nghỉ cả ngày có mốc', dayInput({ record: fullDay({ in1: '08:40' }), leaves: [leave('FULL_DAY', 'P')] })],
  ['ngày lễ', dayInput({ calendar: workCalendar([D]), record: fullDay({ in1: '08:40' }) })],
  ['trước GoLive', dayInput({ workDate: d('2026-12-04'), record: fullDay({ in1: '08:40', date: d('2026-12-04') }) })],
  [
    'làm bù tới 18:30, dư phút sau giờ',
    dayInput({
      record: fullDay({ in1: '08:20', out2: '18:30' }),
      requests: [graced('MORNING')],
    }),
  ],
  [
    'Thứ 7 có mốc',
    dayInput({
      workDate: d('2026-12-12'),
      record: record({ in1: '08:10', out2: '17:30', date: d('2026-12-12') }),
    }),
  ],
];
