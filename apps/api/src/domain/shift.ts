import type { ShiftName } from '../shared/model/attendance.js';
import type { OnShiftPunches, ShiftConfig } from '../shared/ports/attendance-rules.js';
import { instantAt, parseLocalTime, type LocalDate } from '../shared/time.js';

/** Khung bấm Out chiều đóng lúc này (design mục 7, mục 8). */
const AFTERNOON_OUT_CLOSES_AT = parseLocalTime('23:59');

const MINUTE_MS = 60_000;

export type Punch = 'IN_MORNING' | 'OUT_MORNING' | 'IN_AFTERNOON' | 'OUT_AFTERNOON';

function shiftTimes(shift: ShiftName, shifts: ShiftConfig) {
  return shift === 'MORNING' ? shifts.morning : shifts.afternoon;
}

export function shiftStart(workDate: LocalDate, shift: ShiftName, shifts: ShiftConfig): Date {
  return instantAt(workDate, shiftTimes(shift, shifts).start);
}

export function shiftEnd(workDate: LocalDate, shift: ShiftName, shifts: ShiftConfig): Date {
  return instantAt(workDate, shiftTimes(shift, shifts).end);
}

/** Số phút trọn từ `from` tới `to`, làm tròn xuống; âm nếu `to` trước `from`. */
export function wholeMinutes(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / MINUTE_MS);
}

/** Phút muộn tính từ đầu ca; trong khung đúng giờ thì 0. */
export function shiftLateMinutes(
  workDate: LocalDate,
  shift: ShiftName,
  punchIn: Date,
  shifts: ShiftConfig,
): number {
  const m = wholeMinutes(shiftStart(workDate, shift, shifts), punchIn);
  return m > shifts.onTimeWindowMinutes ? m : 0;
}

export function shiftEarlyMinutes(
  workDate: LocalDate,
  shift: ShiftName,
  punchOut: Date,
  shifts: ShiftConfig,
): number {
  return Math.max(0, wholeMinutes(punchOut, shiftEnd(workDate, shift, shifts)));
}

/** Khung bấm của mốc đóng lúc này: In sáng 12:00, Out sáng 13:30, In chiều 17:30, Out chiều 23:59. */
export function punchClosesAt(workDate: LocalDate, punch: Punch, shifts: ShiftConfig): Date {
  switch (punch) {
    case 'IN_MORNING':
      return instantAt(workDate, shifts.morning.end);
    case 'OUT_MORNING':
      return instantAt(workDate, shifts.afternoon.start);
    case 'IN_AFTERNOON':
      return instantAt(workDate, shifts.afternoon.end);
    case 'OUT_AFTERNOON':
      return instantAt(workDate, AFTERNOON_OUT_CLOSES_AT);
  }
}

/** Đúng khi ca thiếu một mốc mà khung bấm của mốc đó đã đóng. */
export function isShiftClosed(
  workDate: LocalDate,
  shift: ShiftName,
  punchIn: Date | null,
  punchOut: Date | null,
  now: Date,
  shifts: ShiftConfig,
): boolean {
  const [inPunch, outPunch]: [Punch, Punch] = shift === 'MORNING' ? ['IN_MORNING', 'OUT_MORNING'] : ['IN_AFTERNOON', 'OUT_AFTERNOON'];
  const closed = (p: Punch) => now.getTime() >= punchClosesAt(workDate, p, shifts).getTime();
  return (punchIn === null && closed(inPunch)) || (punchOut === null && closed(outPunch));
}

/**
 * Đang trong ca lúc `now` (ADR 0011): có ca đã có mốc In, chưa có mốc Out mà khung Out của ca đó còn mở
 * (`punchClosesAt`). Chỉ đọc mốc, tự bấm hay chấm hộ đều tính, nên nghỉ phép hay ngày lễ không cần luật riêng.
 * `record`: bản ghi chấm công của người đó ngày của `now`.
 */
export function isOnShift(record: OnShiftPunches | null, now: Date, shifts: ShiftConfig): boolean {
  if (record === null) return false;
  const open = (shift: ShiftName, punchIn: Date | null, punchOut: Date | null) =>
    punchIn !== null && punchOut === null && !isShiftClosed(record.workDate, shift, punchIn, punchOut, now, shifts);
  return open('MORNING', record.inMorning, record.outMorning) || open('AFTERNOON', record.inAfternoon, record.outAfternoon);
}
