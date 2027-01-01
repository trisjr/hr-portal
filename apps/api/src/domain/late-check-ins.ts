import type { ShiftName } from '../shared/model/attendance.js';
import type { LateCheckIn } from '../shared/model/late-reminder.js';
import type { DayInput } from '../shared/ports/attendance-rules.js';
import { evaluateDay, punchesOf } from './evaluate-day.js';
import { shiftStart, wholeMinutes } from './shift.js';

/** Giá trị này đi qua contract và vào nhật ký thẻ, nên là mã viết hoa (ADR 0014). */
const GRACE = { none: 'NONE', pending: 'PENDING', approved: 'APPROVED' } as const;

/** Các lần In muộn của một người trong một ngày. Ca `Ro` vẫn tính; ca nghỉ phép, Ngày lễ, cuối tuần, ngoài phạm vi thì không. */
export function lateCheckIns(input: DayInput): LateCheckIn[] {
  const { morning, afternoon } = evaluateDay(input);
  const lateIn = (shift: ShiftName, { kind, grace }: typeof morning): LateCheckIn[] => {
    const { punchIn } = punchesOf(input, shift);
    if (kind !== 'work' || punchIn === null) return [];
    const lateMinutes = wholeMinutes(shiftStart(input.workDate, shift, input.shifts), punchIn);
    return lateMinutes < 1 ? [] : [{ date: input.workDate, shift, checkIn: punchIn, lateMinutes, grace: GRACE[grace] }];
  };
  return [...lateIn('MORNING', morning), ...lateIn('AFTERNOON', afternoon)];
}
