import type { LogworkStatus, ShiftName, ShiftStatus, SourceAudit } from '../shared/model/attendance.js';
import { isCounted, isEligible, type Role } from '../shared/model/employee.js';
import type { HrRequest } from '../shared/model/request.js';
import type { Unit } from '../shared/model/unit.js';
import type {
  AttendanceRules,
  DayInput,
  ShiftCell,
  ShiftConfig,
  Violation,
} from '../shared/ports/attendance-rules.js';
import { calendarWithin } from '../shared/calendar.js';
import { datasetCalendar } from './dataset-loader.js';
import type { ReportContext, ReportDataset } from '../shared/ports/reports.js';
import { addDays, type LocalDate } from '../shared/time.js';

export interface ShiftFact {
  shift: ShiftName;
  /** Từ `computeDay`; `null` khi ca đang mở hoặc ngoài phạm vi. */
  status: ShiftStatus | null;
  /** Từ `describeDay`. */
  cell: ShiftCell;
  hasIn: boolean;
  hasOut: boolean;
  /** Từ `shiftLateMinutes` của mốc In; 0 khi chưa có In. */
  lateMinutes: number;
  earlyMinutes: number;
  graced: boolean;
  violations: Violation[];
  /** Từ `describeDay`: ca vắng còn hiệu lực phủ ca này. */
  absenceCovered: boolean;
}

/** Một nhân viên trong một ngày: đơn vị đếm của mọi báo cáo. */
export interface DayFact {
  personnelId: string;
  fullName: string;
  role: Role;
  /** Unit tại ngày đó: `record.unit`, nếu không có bản ghi thì `Employee.unit`. */
  unit: Unit | null;
  date: LocalDate;
  /** Ngày nằm trong `StartDate`–`EndDate`. */
  eligible: boolean;
  shifts: [ShiftFact, ShiftFact];
  dayViolations: Violation[];
  shortfallMinutes: number;
  isCompensated: boolean;
  logworkStatus: LogworkStatus | null;
  sourceAudit: SourceAudit[];
  /** Đơn của người đó, ngày đó. */
  requests: HrRequest[];
}

export interface FactsInput {
  dataset: Pick<ReportDataset, 'employees' | 'records' | 'leaves' | 'holidays' | 'swapWorkdays' | 'requests'>;
  dates: LocalDate[];
  ctx: ReportContext;
  rules: AttendanceRules;
  shifts: ShiftConfig;
}

export interface PersonRef {
  personnelId: string;
  fullName: string;
  unit: Unit | null;
}

const keyOf = (personnelId: string, date: LocalDate) => `${personnelId}|${date}`;

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = map.get(k);
    if (list) list.push(item);
    else map.set(k, [item]);
  }
  return map;
}

export function buildFacts(input: FactsInput): DayFact[] {
  const { dataset, dates, ctx, rules, shifts } = input;
  const calendar = datasetCalendar(dataset);
  const records = new Map(dataset.records.map((r) => [keyOf(r.personnelId, r.workDate), r]));
  const leaves = groupBy(dataset.leaves, (l) => keyOf(l.personnelId, l.date));
  const requests = groupBy(dataset.requests, (r) => keyOf(r.personnelId, r.workDate));
  const people = dataset.employees.filter(isCounted);

  const facts: DayFact[] = [];
  for (const date of dates) {
    const horizon = addDays(date, 31);
    const dayCalendar = calendarWithin(calendar, date, horizon);
    for (const employee of people) {
      const key = keyOf(employee.personnelId, date);
      const record = records.get(key) ?? null;
      const dayRequests = requests.get(key) ?? [];
      const dayInput: DayInput = {
        now: ctx.now,
        workDate: date,
        goLiveDate: ctx.goLiveDate,
        employee,
        record,
        leaves: leaves.get(key) ?? [],
        calendar: dayCalendar,
        requests: dayRequests,
        shifts,
      };
      const result = rules.computeDay(dayInput);
      const detail = rules.describeDay(dayInput);
      // Ngày không làm việc (cuối tuần, ngày lễ): mốc trong bản ghi (nếu Admin chấm hộ) không phải
      // check-in/check-out của ca.
      const workingDay = rules.isWorkingDay(date, dayCalendar);
      const lateOf = (shift: ShiftName, at: Date | null) =>
        !workingDay || at === null ? 0 : rules.shiftLateMinutes(date, shift, at, shifts);
      const present = (at: Date | null | undefined) => workingDay && at != null;

      facts.push({
        personnelId: employee.personnelId,
        fullName: employee.fullName,
        role: employee.role,
        unit: record?.unit ?? employee.unit,
        date,
        eligible: isEligible(employee, date),
        shifts: [
          {
            shift: 'MORNING',
            status: result.shift1Status,
            cell: detail.morning.cell,
            hasIn: present(record?.inMorning),
            hasOut: present(record?.outMorning),
            lateMinutes: lateOf('MORNING', record?.inMorning ?? null),
            earlyMinutes: detail.morning.earlyMinutes,
            graced: detail.morning.graced,
            violations: detail.morning.violations,
            absenceCovered: detail.morning.absenceCovered,
          },
          {
            shift: 'AFTERNOON',
            status: result.shift2Status,
            cell: detail.afternoon.cell,
            hasIn: present(record?.inAfternoon),
            hasOut: present(record?.outAfternoon),
            lateMinutes: lateOf('AFTERNOON', record?.inAfternoon ?? null),
            earlyMinutes: detail.afternoon.earlyMinutes,
            graced: detail.afternoon.graced,
            violations: detail.afternoon.violations,
            absenceCovered: detail.afternoon.absenceCovered,
          },
        ],
        dayViolations: detail.dayViolations,
        shortfallMinutes: result.shortfallMinutes,
        isCompensated: result.isCompensated,
        logworkStatus: record?.logworkStatus ?? null,
        sourceAudit: record?.sourceAudit ?? [],
        requests: dayRequests,
      });
    }
  }
  return facts;
}
