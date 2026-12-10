// Mốc giờ trong ngày của một ca mà job, bot, site và báo cáo cùng dùng. Toàn hàm thuần.
import type { ShiftName } from './model/attendance.js';
import type { ShiftConfig } from './ports/attendance-rules.js';
import { instantAt, parseLocalTime, type LocalDate } from './time.js';

/** Giờ kiểm ca vắng (issue #36): ca chưa có mốc In lúc này thành ca vắng. */
export const ABSENT_AM_AT = parseLocalTime('08:30');
export const ABSENT_PM_AT = parseLocalTime('14:00');

const MINUTE_MS = 60_000;

/** Lúc ca `shift` của `date` thành ca vắng nếu chưa có mốc In (08:30 sáng, 14:00 chiều). */
export const absentAt = (date: LocalDate, shift: ShiftName): Date => instantAt(date, shift === 'MORNING' ? ABSENT_AM_AT : ABSENT_PM_AT);

/** Lúc khung In của ca `shift` ngày `date` mở: trước giờ bắt đầu ca `checkInOpensBeforeMinutes` phút. */
export function checkInOpensAt(date: LocalDate, shift: ShiftName, shifts: ShiftConfig): Date {
  const start = shift === 'MORNING' ? shifts.morning.start : shifts.afternoon.start;
  return new Date(instantAt(date, start).getTime() - shifts.checkInOpensBeforeMinutes * MINUTE_MS);
}
