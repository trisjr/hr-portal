import type { ShiftName } from '../shared/model/attendance.js';
import type { DayInput } from '../shared/ports/attendance-rules.js';
import type { LocalDate } from '../shared/time.js';
import { evaluateDay, punchesOf } from './evaluate-day.js';
import { shiftStart, wholeMinutes } from './shift.js';

/** Một lần In sau giờ bắt đầu ca, để nhắc (Mail nhắc đi muộn, Tin nhắc đi muộn); không dùng để tính công. */
export interface LateCheckIn {
  date: LocalDate;
  shift: ShiftName;
  checkIn: Date;
  /** Phút trọn từ giờ bắt đầu ca, từ 1; không về 0 trong khung đúng giờ như `shiftLateMinutes`. */
  lateMinutes: number;
  /** Đơn ân hạn của ca; bị từ chối thì `none`. */
  grace: 'none' | 'pending' | 'approved';
}

/** Các lần In muộn của một người trong một ngày. Ca `Ro` vẫn tính; ca nghỉ phép, Ngày lễ, cuối tuần, ngoài phạm vi thì không. */
export function lateCheckIns(input: DayInput): LateCheckIn[] {
  const { morning, afternoon } = evaluateDay(input);
  const lateIn = (shift: ShiftName, { kind, grace }: typeof morning): LateCheckIn[] => {
    const { punchIn } = punchesOf(input, shift);
    if (kind !== 'work' || punchIn === null) return [];
    const lateMinutes = wholeMinutes(shiftStart(input.workDate, shift, input.shifts), punchIn);
    return lateMinutes < 1 ? [] : [{ date: input.workDate, shift, checkIn: punchIn, lateMinutes, grace }];
  };
  return [...lateIn('MORNING', morning), ...lateIn('AFTERNOON', afternoon)];
}
