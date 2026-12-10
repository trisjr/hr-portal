import type { AttendanceRecord, LogworkStatus, ShiftName } from '../model/attendance.js';
import type { Employee } from '../model/employee.js';
import type { Leave } from '../model/leave.js';
import type { HrRequest } from '../model/request.js';
import type { LocalDate, LocalTime } from '../time.js';
import type { WorkCalendar } from '../calendar.js';
import type { DailyLogwork } from './logwork.js';

export interface ShiftConfig {
  morning: { start: LocalTime; end: LocalTime };
  afternoon: { start: LocalTime; end: LocalTime };
  onTimeWindowMinutes: number;
  /** Khung bấm In mở trước giờ bắt đầu ca bao nhiêu phút; chỉ dời giờ mở, không cộng phút nào. */
  checkInOpensBeforeMinutes: number;
}

export interface DayInput {
  now: Date;
  workDate: LocalDate;
  goLiveDate: LocalDate;
  employee: Employee;
  record: AttendanceRecord | null;
  /** Chỉ của người đó, ngày đó. */
  leaves: Leave[];
  /** Lịch quanh `workDate`, ít nhất phủ `workDate`. */
  calendar: WorkCalendar;
  /** Chỉ của người đó, ngày đó. */
  requests: HrRequest[];
  shifts: ShiftConfig;
}

export type DayResult = Pick<
  AttendanceRecord,
  | 'shift1Status'
  | 'shift2Status'
  | 'dailyCode'
  | 'lateMinutes'
  | 'earlyMinutes'
  | 'shortfallMinutes'
  | 'isCompensated'
>;

export interface GraceCheckInput {
  /** Ngày của lượt muộn; domain tự lọc `weekRequests` theo tuần Thứ 2 đến CN chứa ngày này. */
  workDate: LocalDate;
  lateMinutes: number;
  /** Có nhập lý do lúc bấm thẻ muộn. */
  hasReason: boolean;
  /** Các đơn của người đó quanh `workDate` (ít nhất [`workDate − 6`, `workDate + 6`]), mọi loại. */
  weekRequests: HrRequest[];
  /** Bỏ qua đơn này khi đếm, dùng lúc kiểm tra lại khi duyệt. */
  excludeRequestId: string | null;
}

/** Mã của một ca trong bảng công. `null`: ca đang mở, chưa tới, hoặc Thứ 7/CN không phải ngày lễ. */
export type ShiftCell = 'X' | 'P' | 'Ô' | 'KL' | 'L' | 'Ro' | 'PENDING' | '—' | null;

/** `ABSENT_UNEXCUSED`: ca vắng quyết Vắng không phép. `TIME_RULE_BREACH`: Admin đánh dấu vi phạm nội quy về thời gian. */
export type Violation = 'LATE_NOT_GRACED' | 'EARLY_LEAVE' | 'NO_LOGWORK' | 'ABSENT_UNEXCUSED' | 'TIME_RULE_BREACH';

export interface ShiftDetail {
  cell: ShiftCell;
  lateMinutes: number;
  earlyMinutes: number;
  graced: boolean;
  /** `LATE_NOT_GRACED`, `EARLY_LEAVE`, và vi phạm từ quyết định ca vắng của ca này. */
  violations: Violation[];
  /**
   * Ca có ca vắng còn hiệu lực (chưa quyết, Pending hay đã quyết; ca chiều cũng tính khi ca sáng quyết "Full day") và
   * chưa có mốc In. Ô `Ro` của ca này là của ca vắng, không phải thiếu mốc.
   */
  absenceCovered: boolean;
}

export interface DayDetail {
  morning: ShiftDetail;
  afternoon: ShiftDetail;
  /** Chỉ `NO_LOGWORK`. */
  dayViolations: Violation[];
}

/** Ngày và bốn mốc của bản ghi, đủ để biết có đang trong ca không. */
export type OnShiftPunches = Pick<AttendanceRecord, 'workDate' | 'inMorning' | 'outMorning' | 'inAfternoon' | 'outAfternoon'>;

/** Bốn mốc của một ngày, đủ để tính Giờ làm. */
export type WorkedPunches = Pick<AttendanceRecord, 'inMorning' | 'outMorning' | 'inAfternoon' | 'outAfternoon'>;

export interface LogworkStatusInput {
  employee: Employee;
  daily: DailyLogwork;
  /** Chỉ của người đó, ngày đó. */
  leaves: Leave[];
  /** Chỉ của người đó, ngày đó. */
  requests: HrRequest[];
}

/** Hàm thuần, cài bởi `attendance-rules`. */
export interface AttendanceRules {
  computeDay(input: DayInput): DayResult;
  /** Ô từng ca và vi phạm, cùng nguồn tính với `computeDay`. */
  describeDay(input: DayInput): DayDetail;
  /** Số phút muộn của một mốc In (làm tròn xuống theo phút); 0 là đúng giờ. */
  shiftLateMinutes(workDate: LocalDate, shift: ShiftName, punchIn: Date, shifts: ShiftConfig): number;
  logworkStatusOf(input: LogworkStatusInput): LogworkStatus;
  /** Số công bị trừ (bội số của 0.25) từ tổng phút thiếu hụt lũy kế của tháng. */
  monthlyDeduction(totalShortfallMinutes: number): number;
  isGraceEligible(input: GraceCheckInput): boolean;
  /** Ngày làm việc theo lịch (ADR 0015). */
  isWorkingDay(date: LocalDate, calendar: WorkCalendar): boolean;
  /** Thứ 7 hoặc CN mà công ty nghỉ, theo lịch; không xét Ngày lễ. */
  isWeekend(date: LocalDate, calendar: WorkCalendar): boolean;
  /** Giờ làm: tổng giờ hai ca, In sớm tính từ đầu ca, cả ngày tối đa 8 giờ, ca thiếu In hoặc Out tính 0; giờ thập phân làm tròn 2 chữ số. */
  workedHours(workDate: LocalDate, record: WorkedPunches | null, shifts: ShiftConfig): number;
  /** Đang trong ca lúc `now` theo bản ghi ngày của `now` (ADR 0011): agent ghi logwork thẳng, không thành bản nháp. */
  isOnShift(record: OnShiftPunches | null, now: Date, shifts: ShiftConfig): boolean;
}
