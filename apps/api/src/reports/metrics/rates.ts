import type { ShiftStatus } from '../../shared/model/attendance.js';
import type { DayFact, ShiftFact } from '../facts.js';

export interface RateValue {
  numerator: number;
  denominator: number;
  /** `null` khi mẫu số 0 (hiện `—`, không hiện 0%). */
  value: number | null;
}

const rate = (numerator: number, denominator: number): RateValue => ({
  numerator,
  denominator,
  value: denominator === 0 ? null : numerator / denominator,
});

const LEAVE_PLAIN: ShiftStatus[] = ['P', 'Ô', 'L'];
const ABSENT: ShiftStatus[] = ['P', 'KL', 'Ô', 'Ro'];

/** Mọi ca của các fact, bỏ ca ngoài phạm vi tính công (`—`). */
export function scheduledShifts(facts: DayFact[]): ShiftFact[] {
  return facts.flatMap((f) => f.shifts).filter((s) => s.cell !== '—');
}

/** Ca đang mở: chưa đóng khung giờ, chưa có trạng thái. */
export function isOpenShift(s: ShiftFact): boolean {
  return s.status === null && s.cell === null;
}

/**
 * Attendance Rate (design 11), đếm theo ca. Tử số: ca đã làm (`ON_TIME` hoặc `LATE`, theo
 * `status` chứ không theo `cell`, vì ca `LATE` có `LATE_GRACE` đang chờ có `cell = PENDING`).
 * Mẫu số: ca theo lịch, trừ P, Ô, L và trừ ca đang mở; `KL`, `Ro` ở trong mẫu số.
 */
export function attendanceRate(facts: DayFact[]): RateValue & { openShifts: number } {
  let numerator = 0;
  let denominator = 0;
  let openShifts = 0;
  for (const s of scheduledShifts(facts)) {
    if (isOpenShift(s)) {
      openShifts += 1;
      continue;
    }
    if (s.status !== null && LEAVE_PLAIN.includes(s.status)) continue;
    denominator += 1;
    if (s.status === 'ON_TIME' || s.status === 'LATE') numerator += 1;
  }
  return { ...rate(numerator, denominator), openShifts };
}

/** On-time Rate: mọi mốc In đang có (mọi nguồn, kể cả ca chưa có Out). Đúng giờ là `lateMinutes = 0`. */
export function onTimeRate(facts: DayFact[]): RateValue {
  const withIn = scheduledShifts(facts).filter((s) => s.hasIn);
  return rate(withIn.filter((s) => s.lateMinutes === 0).length, withIn.length);
}

/** Absence Rate: ca vắng (P, KL, Ô, Ro) trên ca theo lịch, trừ L và ca đang mở. */
export function absenceRate(facts: DayFact[]): RateValue {
  let numerator = 0;
  let denominator = 0;
  for (const s of scheduledShifts(facts)) {
    if (isOpenShift(s) || s.status === 'L') continue;
    denominator += 1;
    if (s.status !== null && ABSENT.includes(s.status)) numerator += 1;
  }
  return rate(numerator, denominator);
}
