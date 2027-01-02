import type { ShiftName, ShiftStatus } from '../shared/model/attendance.js';
import type { LeaveType } from '../shared/model/leave.js';
import { isFullDayAbsence, isOpenRequest, type HrRequest } from '../shared/model/request.js';
import type {
  DayDetail,
  DayInput,
  DayResult,
  ShiftCell,
  ShiftDetail,
  Violation,
} from '../shared/ports/attendance-rules.js';
import { isHoliday, isWeekend, isWorkingDay } from '../shared/calendar.js';
import { formatDailyCode, type HalfCode } from './daily-code.js';
import { isLogworkViolation } from './logwork.js';
import { isShiftClosed, shiftEarlyMinutes, shiftEnd, shiftLateMinutes, wholeMinutes } from './shift.js';

export interface ShiftEval {
  kind: 'out-of-scope' | 'none' | 'holiday' | 'leave' | 'work';
  status: ShiftStatus | null;
  /** Mã của ca để ghép `DailyCode`. */
  half: HalfCode | null;
  /** Có đủ In, Out và Out ≥ In. */
  valid: boolean;
  lateMinutes: number;
  earlyMinutes: number;
  grace: 'none' | 'pending' | 'approved';
  /** Out sớm hơn In: số phút muộn và sớm đo từ hai mốc mâu thuẫn. */
  reversed: boolean;
  /** Ca đã đóng mà không có công vì ca vắng còn chờ Admin quyết (ô `PENDING`). */
  absencePending: boolean;
  /** Ca vắng còn hiệu lực phủ ca này (xem `ShiftDetail.absenceCovered`). */
  absenceCovered: boolean;
  /** Vi phạm từ quyết định ca vắng (`ABSENT_UNEXCUSED`, `TIME_RULE_BREACH`), chỉ ở ca của chính đơn. */
  absenceViolations: Violation[];
}

export interface DayEval {
  morning: ShiftEval;
  afternoon: ShiftEval;
  result: DayResult;
}

/** Hai dòng nghỉ trùng một ca: KL > Ô > P (design mục 7). */
const LEAVE_PRIORITY: LeaveType[] = ['KL', 'Ô', 'P'];

function shiftEval(kind: ShiftEval['kind'], fields: Partial<ShiftEval> = {}): ShiftEval {
  return {
    kind,
    status: null,
    half: null,
    valid: false,
    lateMinutes: 0,
    earlyMinutes: 0,
    grace: 'none',
    reversed: false,
    absencePending: false,
    absenceCovered: false,
    absenceViolations: [],
    ...fields,
  };
}

export function isInScope(input: DayInput): boolean {
  const { workDate, goLiveDate, employee } = input;
  return (
    workDate >= goLiveDate &&
    workDate >= employee.startDate &&
    (employee.endDate === null || workDate <= employee.endDate) &&
    employee.attendanceRequired
  );
}

function leaveTypeFor(input: DayInput, shift: ShiftName): LeaveType | null {
  const types = new Set(
    input.leaves.filter((l) => l.half === 'FULL_DAY' || l.half === shift).map((l) => l.type),
  );
  return LEAVE_PRIORITY.find((t) => types.has(t)) ?? null;
}

export function punchesOf(input: DayInput, shift: ShiftName): { punchIn: Date | null; punchOut: Date | null } {
  const r = input.record;
  if (r === null) return { punchIn: null, punchOut: null };
  return shift === 'MORNING'
    ? { punchIn: r.inMorning, punchOut: r.outMorning }
    : { punchIn: r.inAfternoon, punchOut: r.outAfternoon };
}

/** Tin đơn `LATE_GRACE` đã duyệt, không xét lại ngưỡng 30 phút (design mục 7). */
function graceOf(input: DayInput, shift: ShiftName): ShiftEval['grace'] {
  const r = input.requests.find((q) => q.type === 'LATE_GRACE' && q.shift === shift);
  if (r?.status === 'ACCEPTED') return 'approved';
  if (r !== undefined && isOpenRequest(r.status)) return 'pending';
  return 'none';
}

function evalWorkShift(input: DayInput, shift: ShiftName): ShiftEval {
  const { workDate, shifts, now } = input;
  const { punchIn, punchOut } = punchesOf(input, shift);
  const lateMinutes = punchIn === null ? 0 : shiftLateMinutes(workDate, shift, punchIn, shifts);
  const earlyMinutes = punchOut === null ? 0 : shiftEarlyMinutes(workDate, shift, punchOut, shifts);
  const reversed = punchIn !== null && punchOut !== null && punchOut.getTime() < punchIn.getTime();
  const base = { lateMinutes, earlyMinutes, grace: graceOf(input, shift), reversed };

  if (punchIn !== null && punchOut !== null && !reversed) {
    return shiftEval('work', { ...base, valid: true, status: lateMinutes > 0 ? 'LATE' : 'ON_TIME', half: 'X' });
  }
  if (!reversed && !isShiftClosed(workDate, shift, punchIn, punchOut, now, shifts)) {
    return shiftEval('work', base);
  }

  // Ca hỏng: thiếu mốc mà khung bấm đã đóng, hoặc Out sớm hơn In. Chỉ chấm hộ mới sửa được (ADR 0001).
  return shiftEval('work', { ...base, status: 'Ro', half: 'Ro' });
}

/**
 * Ca vắng phủ ca `shift` trong các đơn một ngày của một người: ca vắng của chính ca đó, hoặc ca sáng đã quyết "Full day".
 * Ca vắng đã hủy (người đó bấm In) không tính.
 */
export function absenceFor(requests: HrRequest[], shift: ShiftName): HrRequest | null {
  const absences = requests.filter((r) => r.type === 'ABSENT_SHIFT' && (isOpenRequest(r.status) || r.status === 'ACCEPTED'));
  return (
    absences.find((r) => r.shift === shift) ??
    absences.find((r) => shift === 'AFTERNOON' && isFullDayAbsence(r)) ??
    null
  );
}

/**
 * Ca không có mốc In mà có ca vắng (mốc In luôn thắng): P, KL theo quyết định; Vắng không phép là `Ro` kèm một vi phạm;
 * ô vi phạm nội quy thêm một vi phạm. Vi phạm chỉ ghi ở ca của đơn, nên "Full day" vẫn là một vi phạm. Ca vắng chưa
 * quyết hoặc Pending: không có công, ca đã đóng thì ô là `PENDING`. `null`: không có ca vắng, tính như ca làm.
 */
function evalAbsentShift(input: DayInput, shift: ShiftName): ShiftEval | null {
  const absence = absenceFor(input.requests, shift);
  if (absence === null || punchesOf(input, shift).punchIn !== null) return null;
  const decision = absence.absence;
  if (absence.status !== 'ACCEPTED' || decision === null) {
    const work = evalWorkShift(input, shift);
    return { ...work, absencePending: work.status === 'Ro', absenceCovered: true };
  }
  const violations: Violation[] = [];
  if (absence.shift === shift && decision.code === 'Ro') violations.push('ABSENT_UNEXCUSED');
  if (absence.shift === shift && decision.ruleBreach) violations.push('TIME_RULE_BREACH');
  if (decision.code === 'Ro') {
    return shiftEval('work', { status: 'Ro', half: 'Ro', absenceCovered: true, absenceViolations: violations });
  }
  return shiftEval('leave', {
    status: decision.code,
    half: decision.code,
    absenceCovered: true,
    absenceViolations: violations,
  });
}

function evalShift(input: DayInput, shift: ShiftName): ShiftEval {
  if (!isInScope(input)) return shiftEval('out-of-scope');
  if (isHoliday(input.workDate, input.calendar)) return shiftEval('holiday', { status: 'L', half: 'L' });
  if (isWeekend(input.workDate, input.calendar)) return shiftEval('none');
  const leave = leaveTypeFor(input, shift);
  if (leave !== null) return shiftEval('leave', { status: leave, half: leave });
  return evalAbsentShift(input, shift) ?? evalWorkShift(input, shift);
}

/**
 * Phút làm sau giờ kết thúc ca cuối có làm (ca chiều, hoặc ca sáng nếu ca chiều không phải ca làm).
 * 0 khi ca cuối không hợp lệ.
 */
function compensationOf(input: DayInput, morning: ShiftEval, afternoon: ShiftEval): number {
  const shift: ShiftName | null = afternoon.kind === 'work' ? 'AFTERNOON' : morning.kind === 'work' ? 'MORNING' : null;
  if (shift === null) return 0;
  const last = shift === 'AFTERNOON' ? afternoon : morning;
  const { punchOut } = punchesOf(input, shift);
  if (!last.valid || punchOut === null) return 0;
  return Math.max(0, wholeMinutes(shiftEnd(input.workDate, shift, input.shifts), punchOut));
}

/**
 * Mỗi phút muộn hoặc về sớm vào lũy kế đúng một lần (design mục 7):
 * - Ca `Ro` không góp phút nào, cả muộn lẫn về sớm (ca đó đã mất 0.5 công). Ca đang mở tạm cộng như ca
 *   thường; ca thành `Ro` thì lần tính lại bỏ ra.
 * - Phút muộn được ân hạn chỉ vào lũy kế phần chưa được làm bù.
 * - Ca có Out sớm hơn In không góp phút nào, vì số phút đo từ hai mốc mâu thuẫn.
 */
function shortfallOf(
  morning: ShiftEval,
  afternoon: ShiftEval,
  compensation: number,
): { shortfall: number; gracedLate: number } {
  const counted = [morning, afternoon].filter((s) => !s.reversed && s.status !== 'Ro');
  const gracedLate = counted.filter((s) => s.grace === 'approved').reduce((sum, s) => sum + s.lateMinutes, 0);
  const plain = counted.reduce((sum, s) => sum + (s.grace === 'approved' ? 0 : s.lateMinutes) + s.earlyMinutes, 0);
  return { shortfall: plain + Math.max(0, gracedLate - compensation), gracedLate };
}

export function evaluateDay(input: DayInput): DayEval {
  const morning = evalShift(input, 'MORNING');
  const afternoon = evalShift(input, 'AFTERNOON');
  const compensation = compensationOf(input, morning, afternoon);
  const { shortfall, gracedLate } = shortfallOf(morning, afternoon, compensation);
  return {
    morning,
    afternoon,
    result: {
      shift1Status: morning.status,
      shift2Status: afternoon.status,
      dailyCode: formatDailyCode(morning.half, afternoon.half),
      lateMinutes: morning.lateMinutes + afternoon.lateMinutes,
      earlyMinutes: morning.earlyMinutes + afternoon.earlyMinutes,
      shortfallMinutes: shortfall,
      isCompensated: gracedLate > 0 && compensation >= gracedLate,
    },
  };
}

export function computeDay(input: DayInput): DayResult {
  return evaluateDay(input).result;
}

function cellOf(s: ShiftEval): ShiftCell {
  switch (s.kind) {
    case 'out-of-scope':
      return '—';
    case 'none':
      return null;
    case 'holiday':
    case 'leave':
      return s.half;
    case 'work':
      if (s.valid) return s.grace === 'pending' ? 'PENDING' : 'X';
      if (s.absencePending) return 'PENDING';
      if (s.status === 'Ro') return 'Ro';
      return null;
  }
}

function shiftViolations(s: ShiftEval): Violation[] {
  const violations: Violation[] = [];
  if (s.valid && s.lateMinutes > 0 && s.grace === 'none') violations.push('LATE_NOT_GRACED');
  if (s.valid && s.earlyMinutes > 0) violations.push('EARLY_LEAVE');
  return [...violations, ...s.absenceViolations];
}

function shiftDetail(s: ShiftEval): ShiftDetail {
  return {
    cell: cellOf(s),
    lateMinutes: s.lateMinutes,
    earlyMinutes: s.earlyMinutes,
    graced: s.grace === 'approved',
    violations: shiftViolations(s),
    absenceCovered: s.absenceCovered,
  };
}

/**
 * Ô từng ca và vi phạm, dựng từ cùng một lần đánh giá với `computeDay`. Ngày thiếu logwork chỉ là vi phạm vào ngày làm
 * việc: ngày đã qua thành Ngày lễ hay thôi là Ngày làm thay thì đơn còn đó nhưng hết tác dụng (ADR 0015).
 */
export function describeDay(input: DayInput): DayDetail {
  const { morning, afternoon } = evaluateDay(input);
  return {
    morning: shiftDetail(morning),
    afternoon: shiftDetail(afternoon),
    dayViolations:
      isInScope(input) && isWorkingDay(input.workDate, input.calendar) && isLogworkViolation(input) ? ['NO_LOGWORK'] : [],
  };
}
