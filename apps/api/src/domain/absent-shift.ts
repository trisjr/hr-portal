// Ca vắng (issue #36): ca nào thành ca vắng. Hàm thuần; job 08:30, 14:00 và Xóa mốc dùng chung.
import { recordIdOf, type AttendanceRecord, type ShiftName } from '../shared/model/attendance.js';
import type { Employee } from '../shared/model/employee.js';
import type { Leave } from '../shared/model/leave.js';
import { isFullDayAbsence, type HrRequest } from '../shared/model/request.js';
import type { LocalDate } from '../shared/time.js';
import { isScheduled, leaveFor } from './schedule.js';

/** Người `personnelId` đã có mốc In của ca `shift` ngày `date` trong `records`. */
export const hasIn = (records: AttendanceRecord[], date: LocalDate, personnelId: string, shift: ShiftName) => {
  const id = recordIdOf(date, personnelId);
  const r = records.find((x) => x.recordId === id);
  return (shift === 'MORNING' ? r?.inMorning : r?.inAfternoon) != null;
};

/** Ca sáng đã được quyết "Full day": ca chiều không thành ca vắng nữa. */
export const coveredByFullDay = (requests: HrRequest[], personnelId: string) =>
  requests.some((r) => r.personnelId === personnelId && isFullDayAbsence(r));

/** Dữ liệu một ngày để xét ca vắng. */
export interface AbsentShiftDay {
  leaves: Leave[];
  records: AttendanceRecord[];
  requests: HrRequest[];
}

/**
 * Ca `shift` ngày `date` của `e` thành ca vắng: người phải chấm công, chưa có In, không nghỉ P/KL và chưa được quyết
 * "Full day" từ sáng. Nơi gọi tự kiểm ngày làm việc.
 */
export const isAbsentShift = (e: Employee, date: LocalDate, shift: ShiftName, day: AbsentShiftDay, goLiveDate: LocalDate) =>
  isScheduled(e, date, goLiveDate) &&
  !leaveFor(day.leaves, day.requests, e.personnelId, date, shift) &&
  !hasIn(day.records, date, e.personnelId, shift) &&
  !(shift === 'AFTERNOON' && coveredByFullDay(day.requests, e.personnelId));
