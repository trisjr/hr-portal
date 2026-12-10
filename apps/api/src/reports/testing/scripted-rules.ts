import type { ShiftName, ShiftStatus } from '../../shared/model/attendance.js';
import type {
  AttendanceRules,
  DayDetail,
  DayInput,
  DayResult,
  ShiftCell,
  ShiftConfig,
  ShiftDetail,
  Violation,
} from '../../shared/ports/attendance-rules.js';
import { dayOfWeek, instantAt, type LocalDate } from '../../shared/time.js';

/**
 * Bản `AttendanceRules` giả chỉ dùng trong test của `reports-export`, để cô lập báo cáo khỏi
 * quy tắc công thật. Mỗi ngày của mỗi người có một "kịch bản" cho kết quả của `computeDay`
 * và `describeDay`; hai hàm cùng đọc một kịch bản.
 */
export interface ShiftScript {
  status: ShiftStatus | null;
  cell: ShiftCell;
  earlyMinutes?: number;
  graced?: boolean;
  violations?: Violation[];
  /** Ca vắng còn hiệu lực phủ ca này (`ShiftDetail.absenceCovered`). */
  absenceCovered?: boolean;
}

export interface ScriptedDay {
  shifts: [ShiftScript, ShiftScript];
  shortfall?: number;
  compensated?: boolean;
  dayViolations?: Violation[];
}

/** Các ca hay dùng trong test. */
export const SHIFT = {
  onTime: { status: 'Đúng giờ', cell: 'X' },
  late: { status: 'Muộn', cell: 'X' },
  /** Muộn, đã xin ân hạn và đang chờ duyệt: vẫn là ca đã làm nhưng ô là `Chờ`. */
  lateWaiting: { status: 'Muộn', cell: 'Chờ' },
  leaveP: { status: 'Nghỉ phép (P)', cell: 'P' },
  sick: { status: 'Nghỉ ốm (Ô)', cell: 'Ô' },
  leaveKl: { status: 'Nghỉ không lương (KL)', cell: 'KL' },
  holiday: { status: 'Nghỉ lễ (L)', cell: 'L' },
  absent: { status: 'Vắng (Ro)', cell: 'Ro' },
  /** Ca đang mở, hoặc chưa tới, hoặc cuối tuần. */
  open: { status: null, cell: null },
  /** Ngoài phạm vi tính công (trước go-live, ngoài StartDate–EndDate). */
  outOfScope: { status: null, cell: '—' },
} satisfies Record<string, ShiftScript>;

export function scriptedDay(morning: ShiftScript, afternoon: ShiftScript = morning, extra: Partial<ScriptedDay> = {}): ScriptedDay {
  return { shifts: [morning, afternoon], ...extra };
}

function defaultDay(input: DayInput): ScriptedDay {
  const { workDate, employee } = input;
  const outOfScope =
    !employee.attendanceRequired ||
    workDate < input.goLiveDate ||
    workDate < employee.startDate ||
    (employee.endDate !== null && workDate > employee.endDate);
  if (outOfScope) return scriptedDay(SHIFT.outOfScope);
  if (dayOfWeek(workDate) >= 6) return scriptedDay(SHIFT.open);
  if (input.holidays.includes(workDate)) return scriptedDay(SHIFT.holiday);
  return scriptedDay(SHIFT.onTime);
}

function detailOf(s: ShiftScript): ShiftDetail {
  return {
    cell: s.cell,
    lateMinutes: 0,
    earlyMinutes: s.earlyMinutes ?? 0,
    graced: s.graced ?? false,
    violations: s.violations ?? [],
    absenceCovered: s.absenceCovered ?? false,
  };
}

export function scriptedRules(
  resolve?: (input: DayInput) => ScriptedDay | undefined,
): AttendanceRules {
  const script = (input: DayInput) => resolve?.(input) ?? defaultDay(input);

  return {
    computeDay(input: DayInput): DayResult {
      const day = script(input);
      const [m, a] = day.shifts;
      return {
        shift1Status: m.status,
        shift2Status: a.status,
        dailyCode: m.cell !== null && m.cell === a.cell ? m.cell : null,
        lateMinutes: 0,
        earlyMinutes: (m.earlyMinutes ?? 0) + (a.earlyMinutes ?? 0),
        shortfallMinutes: day.shortfall ?? 0,
        isCompensated: day.compensated ?? false,
      };
    },
    describeDay(input: DayInput): DayDetail {
      const day = script(input);
      return {
        morning: detailOf(day.shifts[0]),
        afternoon: detailOf(day.shifts[1]),
        dayViolations: day.dayViolations ?? [],
      };
    },
    shiftLateMinutes(workDate: LocalDate, shift: ShiftName, punchIn: Date, shifts: ShiftConfig): number {
      const start = instantAt(workDate, shift === 'MORNING' ? shifts.morning.start : shifts.afternoon.start);
      const minutes = Math.floor((punchIn.getTime() - start.getTime()) / 60_000);
      return minutes <= shifts.onTimeWindowMinutes ? 0 : minutes;
    },
    logworkStatusOf: () => 'Không áp dụng',
    monthlyDeduction: (total: number) => Math.floor(total / 120 + 0.5) * 0.25,
    isGraceEligible: () => true,
    isWorkingDay: (date: LocalDate, holidays: LocalDate[]) =>
      dayOfWeek(date) <= 5 && !holidays.includes(date),
    isWeekend: (date: LocalDate) => dayOfWeek(date) >= 6,
    workedHours: () => 0,
    isOnShift: () => false,
  };
}
