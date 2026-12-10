// Chỉ test dùng: domain giả để test việc điều phối của bot, không test quy tắc.
import { isOnShift } from '../../domain/shift.js';
import { workedHours } from '../../domain/worked-hours.js';
import { isWeekend, isWorkingDay, type WorkCalendar } from '../../shared/calendar.js';
import type { LogworkStatus, ShiftName } from '../../shared/model/attendance.js';
import type {
  AttendanceRules,
  DayDetail,
  DayInput,
  DayResult,
  GraceCheckInput,
  LogworkStatusInput,
  OnShiftPunches,
  ShiftConfig,
  WorkedPunches,
} from '../../shared/ports/attendance-rules.js';
import type { LocalDate } from '../../shared/time.js';

export class StubRules implements AttendanceRules {
  readonly calls: { method: string; input: unknown }[] = [];

  dayResult: DayResult = {
    shift1Status: null,
    shift2Status: null,
    dailyCode: null,
    lateMinutes: 0,
    earlyMinutes: 0,
    shortfallMinutes: 0,
    isCompensated: false,
  };
  lateMinutes: (shift: ShiftName, punchIn: Date) => number = () => 0;
  graceEligible: (i: GraceCheckInput) => boolean = (i) => i.lateMinutes < 30;
  logworkStatus: LogworkStatus = 'LOGGED';
  workingDay: (d: LocalDate, calendar: WorkCalendar) => boolean = isWorkingDay;

  private record(method: string, input: unknown): void {
    this.calls.push({ method, input: structuredClone(input) });
  }

  callsOf(method: string): unknown[] {
    return this.calls.filter((c) => c.method === method).map((c) => c.input);
  }

  computeDay(input: DayInput): DayResult {
    this.record('computeDay', input);
    return { ...this.dayResult };
  }

  describeDay(): DayDetail {
    throw new Error('not used by bot');
  }

  shiftLateMinutes(workDate: LocalDate, shift: ShiftName, punchIn: Date, shifts: ShiftConfig): number {
    this.record('shiftLateMinutes', { workDate, shift, punchIn, shifts });
    return this.lateMinutes(shift, punchIn);
  }

  logworkStatusOf(input: LogworkStatusInput): LogworkStatus {
    this.record('logworkStatusOf', input);
    return this.logworkStatus;
  }

  monthlyDeduction(): number {
    throw new Error('not used by bot');
  }

  isGraceEligible(input: GraceCheckInput): boolean {
    this.record('isGraceEligible', input);
    return this.graceEligible(input);
  }

  isWorkingDay(date: LocalDate, calendar: WorkCalendar): boolean {
    this.record('isWorkingDay', { date, calendar });
    return this.workingDay(date, calendar);
  }

  /** Lịch thật. */
  isWeekend(date: LocalDate, calendar: WorkCalendar): boolean {
    return isWeekend(date, calendar);
  }

  /** Quy tắc thật: `pnpm dev` dùng bản này cho sync Bảng giờ. */
  workedHours(workDate: LocalDate, record: WorkedPunches | null, shifts: ShiftConfig): number {
    return workedHours(workDate, record, shifts);
  }

  /** Quy tắc thật: test MCP xét đang trong ca theo mốc thật. */
  isOnShift(record: OnShiftPunches | null, now: Date, shifts: ShiftConfig): boolean {
    return isOnShift(record, now, shifts);
  }
}
