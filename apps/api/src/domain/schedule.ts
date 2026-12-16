// Lịch chấm công: ai phải chấm công ngày nào, ca nào nghỉ phép. Toàn hàm thuần.
import type { ShiftName } from '../shared/model/attendance.js';
import type { Employee } from '../shared/model/employee.js';
import type { Leave, LeaveHalf, LeaveType } from '../shared/model/leave.js';
import { isFullDayAbsence, type HrRequest } from '../shared/model/request.js';
import type { LocalDate } from '../shared/time.js';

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
