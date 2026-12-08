import type { ShiftName } from '../shared/model/attendance.js';
import type { ShiftConfig } from '../shared/ports/attendance-rules.js';
import { instantAt, parseLocalTime, type LocalDate, type LocalTime } from '../shared/time.js';

/** Khung bấm nửa mở `[start, end)`. */
export interface PunchWindow {
  start: Date;
  end: Date;
}

/**
 * Thẻ Check-out chiều đóng lúc 23:59 của `workDate` (design mục 8: khung 17:30–23:59, nửa mở).
 * Cùng mốc với `AFTERNOON_OUT_CLOSES_AT` / `punchClosesAt` trong `src/domain/shift.ts` và job 23:59.
 */
const AFTERNOON_CHECKOUT_CLOSES_AT: LocalTime = parseLocalTime('23:59');

const MINUTE_MS = 60_000;

/**
 * Khung tính theo `workDate` của thẻ, không theo ngày hôm nay. Khung In mở trước giờ bắt đầu ca
 * `checkInOpensBeforeMinutes` phút và đóng lúc hết ca; các mốc đóng của domain (`punchClosesAt`) không đổi.
 */
export function punchWindow(
  workDate: LocalDate,
  card: 'CHECK_IN' | 'CHECK_OUT',
  shift: ShiftName,
  shifts: ShiftConfig,
): PunchWindow {
  const at = (t: LocalTime) => instantAt(workDate, t);
  if (card === 'CHECK_IN') {
    const s = shift === 'Sáng' ? shifts.morning : shifts.afternoon;
    return { start: new Date(at(s.start).getTime() - shifts.checkInOpensBeforeMinutes * MINUTE_MS), end: at(s.end) };
  }
  if (shift === 'Sáng') return { start: at(shifts.morning.end), end: at(shifts.afternoon.start) };
  return { start: at(shifts.afternoon.end), end: at(AFTERNOON_CHECKOUT_CLOSES_AT) };
}

export function isOpen(w: PunchWindow, now: Date): boolean {
  return now.getTime() >= w.start.getTime() && now.getTime() < w.end.getTime();
}
