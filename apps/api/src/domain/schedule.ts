// Lịch chấm công: ai phải chấm công ngày nào, ca nào nghỉ phép, đợt nghỉ kéo dài tới đâu. Toàn hàm thuần.
import { isWorkingDay, type WorkCalendar } from '../shared/calendar.js';
import type { ShiftName } from '../shared/model/attendance.js';
import type { Employee } from '../shared/model/employee.js';
import type { Leave, LeaveHalf, LeaveType } from '../shared/model/leave.js';
import { isFullDayAbsence, type HrRequest } from '../shared/model/request.js';
import { addDays, type LocalDate } from '../shared/time.js';

const SHIFTS: ShiftName[] = ['MORNING', 'AFTERNOON'];

/**
 * Người phải chấm công ngày `date`: `Active`, `AttendanceRequired = Có`, trong `StartDate`–`EndDate`,
 * ngày ≥ `GoLiveDate`. Tính công (`computeDay`) không xét `Active`, lịch chấm công thì xét (Q10). Ngày làm việc do nơi gọi xét.
 */
export function isScheduled(e: Employee, date: LocalDate, goLiveDate: LocalDate): boolean {
  return (
    e.active &&
    e.attendanceRequired &&
    date >= goLiveDate &&
    date >= e.startDate &&
    (e.endDate === null || date <= e.endDate)
  );
}

/**
 * Nghỉ phép phủ ca `shift` ngày `date` của người đó, `undefined` nếu không nghỉ. Hai nguồn, theo thứ tự: dòng nghỉ phép
 * (`FULL_DAY` hoặc đúng ca), rồi ca vắng Admin đã quyết P hoặc KL (ca đó, hoặc ca sáng quyết "Full day"). Mọi nơi cần
 * biết ai nghỉ đọc qua hàm này. `half` là `FULL_DAY` khi nghỉ phủ cả ngày.
 */
export function leaveFor(
  leaves: Leave[],
  requests: HrRequest[],
  personnelId: string,
  date: LocalDate,
  shift: ShiftName,
): { type: LeaveType; half: LeaveHalf } | undefined {
  const row = leaves.find(
    (l) => l.personnelId === personnelId && l.date === date && (l.half === 'FULL_DAY' || l.half === shift),
  );
  if (row) return { type: row.type, half: row.half };
  const absence = requests.find(
    (r) =>
      r.type === 'ABSENT_SHIFT' &&
      r.personnelId === personnelId &&
      r.workDate === date &&
      r.status === 'ACCEPTED' &&
      (r.shift === shift || (shift === 'AFTERNOON' && isFullDayAbsence(r))),
  );
  const code = absence?.absence?.code;
  if (code !== 'P' && code !== 'KL') return undefined;
  return { type: code, half: isFullDayAbsence(absence!) ? 'FULL_DAY' : shift };
}

/** Đợt nghỉ (`TimeOff`, GLOSSARY) của một người, và ngày đi làm lại kèm các ca phải chấm công hôm đó. */
export interface TimeOff {
  from: LocalDate;
  to: LocalDate;
  next: { date: LocalDate; shifts: ShiftName[] };
}

/** Khoảng ngày để tìm đợt nghỉ, và dữ liệu lịch phủ đúng khoảng đó. */
export interface TimeOffWindow {
  from: LocalDate;
  to: LocalDate;
  calendar: WorkCalendar;
  leaves: Leave[];
  requests: HrRequest[];
  goLiveDate: LocalDate;
}

/**
 * Đợt nghỉ chứa `today` của `e`: các ngày liền nhau người đó thuộc lịch chấm công mà không có ca nào (Ngày lễ, cuối tuần,
 * nghỉ phép cả hai ca). `null` khi hôm nay có ca hoặc người đó không phải chấm công hôm nay, khi đợt nghỉ dài quá khoảng
 * `w`, và khi sau đợt nghỉ người đó không còn phải chấm công.
 */
export function timeOffAround(e: Employee, today: LocalDate, w: TimeOffWindow): TimeOff | null {
  // `null`: ngày này người đó không thuộc lịch chấm công. Rỗng: thuộc lịch mà cả ngày không có ca.
  const shiftsOn = (date: LocalDate): ShiftName[] | null => {
    if (!isScheduled(e, date, w.goLiveDate)) return null;
    if (!isWorkingDay(date, w.calendar)) return [];
    return SHIFTS.filter((shift) => leaveFor(w.leaves, w.requests, e.personnelId, date, shift) === undefined);
  };
  const isOff = (date: LocalDate) => shiftsOn(date)?.length === 0;
  if (!isOff(today)) return null;
  let from = today;
  while (from > w.from && isOff(addDays(from, -1))) from = addDays(from, -1);
  let next = addDays(today, 1);
  while (next < w.to && isOff(next)) next = addDays(next, 1);
  const shifts = shiftsOn(next);
  // Chạm đầu khoảng thì không biết đợt nghỉ bắt đầu từ đâu.
  if (from === w.from || shifts === null || shifts.length === 0) return null;
  return { from, to: addDays(next, -1), next: { date: next, shifts } };
}
