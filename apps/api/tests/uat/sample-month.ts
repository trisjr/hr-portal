// Dữ liệu mẫu 25 người × tháng 12/2026 cho UAT #16: đi muộn, nghỉ phép (P, Ô, KL), ngày lễ, mốc cuối tuần, Out muộn sau giờ,
// ca Chờ (đơn ân hạn đang chờ, thiếu Out chiều còn trong hạn giải trình), vắng Ro, chấm hộ có log, người vào và nghỉ giữa
// tháng, người ngoài phạm vi (CEO không phải chấm công, người Active = Không mà thiếu EndDate).
// Bản ghi chấm công là bản jobs sẽ ghi: mốc giờ cộng cột tính toán của `computeDay` thật.
import { emptyRecord } from '../../src/bot/punches.js';
import { SHIFTS, vn } from '../../src/bot/testing/fixtures.js';
import { unitOf } from '../../src/reports/testing/fixtures.js';
import { attendanceRules } from '../../src/domain/index.js';
import { calendarWithin, workCalendar } from '../../src/shared/calendar.js';
import type { AdjustmentLog } from '../../src/shared/model/adjustment-log.js';
import type { AttendanceRecord } from '../../src/shared/model/attendance.js';
import type { Employee, Role } from '../../src/shared/model/employee.js';
import type { Holiday, Leave } from '../../src/shared/model/leave.js';
import { requestIdOf, type HrRequest } from '../../src/shared/model/request.js';
import { addDays, parseLocalDate, type LocalDate } from '../../src/shared/time.js';

const d = parseLocalDate;

export const GO_LIVE = d('2026-12-07');
/** `/xuatcong 12/2026` chạy lúc này: sau tháng, trước hạn giải trình của 31/12 (01/01 là ngày lễ, hạn là 10:00 04/01). */
export const EXPORT_AT = vn('2027-01-04', '09:00');
export const ADMIN = 'TNM501';

type Person = Omit<Employee, 'id'>;

function person(personnelId: string, fullName: string, role: Role, unitName: string | null, patch: Partial<Person> = {}): Person {
  return {
    personnelId,
    fullName,
    email: `${personnelId.toLowerCase()}@tenomad.test`,
    unit: unitName === null ? null : unitOf(unitName),
    role,
    attendanceRequired: true,
    logworkRequired: false,
    active: true,
    startDate: d('2026-01-01'),
    endDate: null,
    unitHistory: null,
    shortName: null,
    clickUpSyncEnabled: false,
    ...patch,
  };
}

const UNITS: [string, string, number][] = [
  ['Mountain', 'TNM1', 6],
  ['Ocean', 'TNM2', 6],
  ['Pixel', 'TNM3', 5],
  ['Moon Nomad', 'TNM4', 5],
];

/** 25 người phải chấm công, CEO, và 1 người Active = Không thiếu EndDate (lỗi dữ liệu, không vào bảng công). */
export function sampleEmployees(): Person[] {
  const people: Person[] = [];
  for (const [unit, prefix, size] of UNITS) {
    for (let i = 1; i <= size; i++) {
      const id = `${prefix}${String(i).padStart(2, '0')}`;
      people.push(person(id, `${i === 1 ? 'Head' : 'Member'} ${unit} ${i}`, i === 1 ? 'Head' : 'Member', unit));
    }
  }
  people.push(person(ADMIN, 'Admin 1', 'Admin', null), person('TNM502', 'Admin 2', 'Admin', null));
  people.push(person('TNM406', 'Member Moon Nomad mới vào', 'Member', 'Moon Nomad', { startDate: d('2026-12-15') }));
  const leaver = people.find((p) => p.personnelId === 'TNM206')!;
  Object.assign(leaver, { fullName: 'Member Ocean đã nghỉ', active: false, endDate: d('2026-12-18') });
  people.push(person('TNM900', 'CEO', 'CEO', null, { attendanceRequired: false }));
  people.push(person('TNM901', 'Member Pixel thiếu EndDate', 'Member', 'Pixel', { active: false }));
  return people;
}

export const SAMPLE_HOLIDAYS: Omit<Holiday, 'id'>[] = [
  { date: d('2026-12-25'), name: 'Nghỉ công ty (giả định cho test)' },
  { date: d('2027-01-01'), name: 'Tết Dương lịch' },
];

export const SAMPLE_LEAVES: Omit<Leave, 'id'>[] = [
  { personnelId: 'TNM104', date: d('2026-12-10'), type: 'P', half: 'FULL_DAY' },
  { personnelId: 'TNM105', date: d('2026-12-11'), type: 'Ô', half: 'MORNING' },
  { personnelId: 'TNM106', date: d('2026-12-14'), type: 'KL', half: 'FULL_DAY' },
];

export const SAMPLE_REQUESTS: HrRequest[] = [
  {
    requestId: requestIdOf('LATE_GRACE', d('2026-12-17'), 'TNM204', 'MORNING'),
    type: 'LATE_GRACE',
    personnelId: 'TNM204',
    workDate: d('2026-12-17'),
    shift: 'MORNING',
    reason: 'Kẹt xe',
    note: null,
    status: 'OPEN',
    approver: ADMIN,
    decidedBy: null,
    decidedAt: null,
    submitDeadline: null,
    createdAt: vn('2026-12-17', '08:26'),
    version: 0,
    absence: null,
  },
];

export const PROXY_LOG: Omit<AdjustmentLog, 'id'> = {
  at: vn('2026-12-21', '10:00'),
  actor: ADMIN,
  subject: 'TNM303',
  source: 'ADMIN_PROXY',
  recordId: 'ATT-20261221-TNM303',
  field: 'InMorning',
  oldValue: null,
  newValue: vn('2026-12-21', '08:00').toISOString(),
  reason: 'Lỗi mạng',
};

type Punches = Pick<AttendanceRecord, 'inMorning' | 'outMorning' | 'inAfternoon' | 'outAfternoon'>;

/** Mốc của một người, một ngày; `null` là không có bản ghi (vắng, nghỉ cả ngày). */
function punchesOf(p: Person, date: string, i: number): Punches | null {
  const t = (time: string) => vn(date, time);
  const jitter = String(i % 10);
  const normal: Punches = {
    inMorning: t(`08:0${jitter}`),
    outMorning: t('12:00'),
    inAfternoon: t(`13:3${jitter}`),
    outAfternoon: t('17:30'),
  };
  switch (`${p.personnelId} ${date}`) {
    case 'TNM102 2026-12-08':
      return { ...normal, inMorning: t('08:20') }; // muộn 20, không lý do
    case 'TNM103 2026-12-09':
      return { ...normal, inMorning: t('08:40') }; // muộn 40, không được ân hạn
    case 'TNM104 2026-12-10':
    case 'TNM106 2026-12-14':
    case 'TNM302 2026-12-15':
      return null; // nghỉ P, nghỉ KL, vắng không giải trình
    case 'TNM105 2026-12-11':
      return { ...normal, inMorning: null, outMorning: null }; // nghỉ Ô buổi sáng
    case 'TNM203 2026-12-16':
      return { ...normal, outAfternoon: t('19:00') }; // Out 19:00: không có OT
    case 'TNM204 2026-12-17':
      return { ...normal, inMorning: t('08:25') }; // muộn 25, đơn ân hạn đang chờ
    case 'TNM205 2026-12-31':
      return { ...normal, outAfternoon: null }; // quên Out chiều, còn trong hạn giải trình
    case 'TNM303 2026-12-21':
      return { ...normal, inMorning: t('08:00') }; // Admin chấm hộ
    default:
      return normal;
  }
}

/** Bản ghi chấm công của cả tháng như jobs sẽ ghi, kể cả bản ghi Thứ 7 (Admin chấm hộ) của TNM202. */
export function sampleRecords(employees: Employee[]): AttendanceRecord[] {
  const out: AttendanceRecord[] = [];
  const calendar = workCalendar(SAMPLE_HOLIDAYS.map((h) => h.date));
  const push = (e: Employee, date: LocalDate, punches: Punches, extra: Partial<AttendanceRecord> = {}) => {
    const base: AttendanceRecord = { ...emptyRecord(e, date), ...punches, sourceAudit: ['SELF'], ...extra };
    const result = attendanceRules.computeDay({
      now: EXPORT_AT,
      workDate: date,
      goLiveDate: GO_LIVE,
      employee: e,
      record: base,
      leaves: SAMPLE_LEAVES.filter((l) => l.personnelId === e.personnelId && l.date === date).map((l, k) => ({ ...l, id: `L${k}` })),
      calendar: calendarWithin(calendar, date, addDays(date, 31)),
      requests: SAMPLE_REQUESTS.filter((r) => r.personnelId === e.personnelId && r.workDate === date),
      shifts: SHIFTS,
    });
    out.push({ ...base, ...result });
  };
  employees.forEach((e, i) => {
    if (!e.attendanceRequired || (!e.active && e.endDate === null)) return;
    for (let date = GO_LIVE; date <= d('2026-12-31'); date = addDays(date, 1)) {
      if (date < e.startDate || (e.endDate !== null && date > e.endDate)) continue;
      if (!attendanceRules.isWorkingDay(date, calendar)) continue;
      const punches = punchesOf(e, date, i);
      if (punches === null) continue;
      push(e, date, punches, e.personnelId === 'TNM303' && date === d('2026-12-21') ? { sourceAudit: ['ADMIN_PROXY'] } : {});
    }
  });
  const weekend = employees.find((e) => e.personnelId === 'TNM202')!;
  push(weekend, d('2026-12-12'), {
    inMorning: vn('2026-12-12', '09:00'),
    outMorning: null,
    inAfternoon: null,
    outAfternoon: vn('2026-12-12', '12:00'),
  });
  return out;
}
