import type { AttendanceRecord, ShiftName } from '../../shared/model/attendance.js';
import { recordIdOf } from '../../shared/model/attendance.js';
import type { DayFact, ShiftFact } from '../facts.js';
import type { Employee, Role } from '../../shared/model/employee.js';
import type { LogworkEntry } from '../../shared/model/logwork.js';
import type { HrRequest } from '../../shared/model/request.js';
import type { Unit } from '../../shared/model/unit.js';
import { requestIdOf } from '../../shared/model/request.js';
import type { ShiftConfig } from '../../shared/ports/attendance-rules.js';
import type { ReportContext, ReportDataset } from '../../shared/ports/reports.js';
import { instantAt, parseLocalDate, parseLocalTime, type LocalDate } from '../../shared/time.js';

export const GO_LIVE = parseLocalDate('2026-12-07');

export const SHIFTS: ShiftConfig = {
  morning: { start: parseLocalTime('08:00'), end: parseLocalTime('12:00') },
  afternoon: { start: parseLocalTime('13:30'), end: parseLocalTime('17:30') },
  onTimeWindowMinutes: 15,
  checkInOpensBeforeMinutes: 15,
};

/**
 * Unit theo tên, id suy từ tên. Mỗi lần gọi trả object mới, để code so Unit theo tham chiếu thay vì theo id thì test đỏ.
 */
export const unitOf = (name: string): Unit => ({ id: `UNIT-${name}`, name });

/** `unitOf`, giữ `null`. */
const unitOrNull = (name: string | null): Unit | null => (name === null ? null : unitOf(name));

interface PersonDef {
  personnelId: string;
  fullName: string;
  unit: string | null;
  role: Role;
  attendanceRequired: boolean;
}

/**
 * 7 người của `world()`. Họ tên chọn để không trùng với chữ nào trong nhãn báo cáo, để test
 * "JSON không chứa tên" không báo sai.
 */
export const PEOPLE = {
  an: { personnelId: 'TNM001', fullName: 'Hồ Quang Nam', unit: 'Mountain', role: 'Member', attendanceRequired: true },
  binh: { personnelId: 'TNM002', fullName: 'Vũ Thị Bích', unit: 'Mountain', role: 'Member', attendanceRequired: true },
  chi: { personnelId: 'TNM003', fullName: 'Đặng Minh Chương', unit: 'Mountain', role: 'Head', attendanceRequired: true },
  dung: { personnelId: 'TNM004', fullName: 'Phan Gia Khánh', unit: 'Ocean', role: 'Member', attendanceRequired: true },
  em: { personnelId: 'TNM005', fullName: 'Lý Hải Yến', unit: 'Ocean', role: 'Head', attendanceRequired: true },
  giang: { personnelId: 'TNM006', fullName: 'Trịnh Công Thắng', unit: null, role: 'Admin', attendanceRequired: true },
  hoa: { personnelId: 'TNM007', fullName: 'Ngô Bảo Châu', unit: null, role: 'CEO', attendanceRequired: false },
} satisfies Record<string, PersonDef>;

const ALL_PEOPLE: PersonDef[] = Object.values(PEOPLE);

let employeeSeq = 0;

export function makeEmployee(over: Partial<Employee> = {}): Employee {
  employeeSeq += 1;
  const personnelId = over.personnelId ?? `TNM9${String(employeeSeq).padStart(2, '0')}`;
  return {
    id: `EMP-${personnelId}`,
    personnelId,
    fullName: `Người thử ${personnelId}`,
    email: `${personnelId.toLowerCase()}@example.test`,
    unit: unitOf('Mountain'),
    role: 'Member',
    attendanceRequired: true,
    logworkRequired: true,
    active: true,
    startDate: parseLocalDate('2026-01-01'),
    endDate: null,
    unitHistory: null,
    shortName: null,
    clickUpSyncEnabled: false,
    ...over,
  };
}

/** Giờ VN `HH:mm` của một ngày thành instant UTC. */
export function punch(date: LocalDate | string, time: string): Date {
  return instantAt(parseLocalDate(date), parseLocalTime(time));
}

export function makeRecord(
  personnelId: string,
  date: LocalDate | string,
  over: Partial<AttendanceRecord> = {},
): AttendanceRecord {
  const workDate = parseLocalDate(date);
  const known = ALL_PEOPLE.find((p) => p.personnelId === personnelId);
  return {
    recordId: recordIdOf(workDate, personnelId),
    workDate,
    personnelId,
    fullName: known?.fullName ?? `Người thử ${personnelId}`,
    unit: unitOf(known?.unit ?? 'Mountain'),
    inMorning: null,
    outMorning: null,
    inAfternoon: null,
    outAfternoon: null,
    shift1Status: null,
    shift2Status: null,
    dailyCode: null,
    lateMinutes: 0,
    earlyMinutes: 0,
    shortfallMinutes: 0,
    isCompensated: false,
    logworkStatus: null,
    clickUpTasks: null,
    sourceAudit: [],
    flags: [],
    punchOrigins: {},
    punchNotes: {},
    ...over,
  };
}

export function makeRequest(over: Partial<HrRequest> & { personnelId: string }): HrRequest {
  const type = over.type ?? 'LATE_GRACE';
  const workDate = over.workDate ?? parseLocalDate('2026-12-08');
  const shift = over.shift === undefined ? 'MORNING' : over.shift;
  return {
    requestId: requestIdOf(type, workDate, over.personnelId, shift),
    type,
    workDate,
    shift,
    reason: 'Lý do thử',
    note: null,
    status: 'OPEN',
    approver: null,
    decidedBy: null,
    decidedAt: null,
    submitDeadline: null,
    createdAt: new Date('2026-12-08T03:00:00Z'),
    version: 0,
    absence: null,
    ...over,
  };
}

export function makeDataset(over: Partial<ReportDataset> = {}): ReportDataset {
  return {
    from: parseLocalDate('2026-11-01'),
    to: parseLocalDate('2027-01-31'),
    employees: [],
    records: [],
    leaves: [],
    holidays: [],
    swapWorkdays: [],
    requests: [],
    logs: [],
    notifications: [],
    logwork: [],
    ...over,
  };
}

let logworkSeq = 0;

/** Một dòng logwork nhập trên site; mặc định hạng mục `Dev`, nội dung riêng cho mỗi dòng. */
export function makeLogworkLine(personnelId: string, workDate: string, over: Partial<LogworkEntry> = {}): LogworkEntry {
  logworkSeq += 1;
  return {
    lineId: String(logworkSeq),
    personnelId,
    workDate: parseLocalDate(workDate),
    addedAt: new Date(`${workDate}T10:00:00Z`),
    category: 'Dev',
    content: `Việc ${logworkSeq}`,
    links: [],
    ...over,
  };
}

export function makeShiftFact(shift: ShiftName, over: Partial<ShiftFact> = {}): ShiftFact {
  return {
    shift,
    status: 'ON_TIME',
    cell: 'X',
    hasIn: true,
    hasOut: true,
    lateMinutes: 0,
    earlyMinutes: 0,
    graced: false,
    violations: [],
    absenceCovered: false,
    ...over,
  };
}

/** `DayFact` dựng tay cho test của lớp `metrics/`. */
export function makeFact(
  over: Partial<Omit<DayFact, 'shifts'>> & { shifts?: [Partial<ShiftFact>, Partial<ShiftFact>] } = {},
): DayFact {
  const { shifts, ...rest } = over;
  return {
    personnelId: 'TNM001',
    fullName: PEOPLE.an.fullName,
    role: 'Member',
    unit: unitOf('Mountain'),
    date: parseLocalDate('2026-12-08'),
    eligible: true,
    shifts: [makeShiftFact('MORNING', shifts?.[0]), makeShiftFact('AFTERNOON', shifts?.[1])],
    dayViolations: [],
    shortfallMinutes: 0,
    isCompensated: false,
    logworkStatus: null,
    sourceAudit: [],
    requests: [],
    ...rest,
  };
}

export function ctxAt(iso: string): ReportContext {
  return { now: new Date(iso), goLiveDate: GO_LIVE };
}

/**
 * 7 người: Hồ Quang Nam, Vũ Thị Bích (Member Mountain), Đặng Minh Chương (Head Mountain),
 * Phan Gia Khánh (Member Ocean), Lý Hải Yến (Head Ocean), Trịnh Công Thắng (Admin),
 * Ngô Bảo Châu (CEO, `attendanceRequired = false`). `GoLiveDate = 2026-12-07`.
 */
export function world(): ReportDataset {
  return makeDataset({
    employees: ALL_PEOPLE.map((p) =>
      makeEmployee({
        personnelId: p.personnelId,
        fullName: p.fullName,
        unit: unitOrNull(p.unit),
        role: p.role,
        attendanceRequired: p.attendanceRequired,
      }),
    ),
  });
}
