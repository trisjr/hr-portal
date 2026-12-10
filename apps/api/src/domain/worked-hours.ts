import type { ShiftName } from '../shared/model/attendance.js';
import type { ShiftConfig, WorkedPunches } from '../shared/ports/attendance-rules.js';
import type { LocalDate } from '../shared/time.js';
import { shiftStart } from './shift.js';

const HOUR_MS = 3_600_000;
const MAX_DAY_MS = 8 * HOUR_MS;

/** Giờ của một ca: In sớm hơn đầu ca thì tính từ đầu ca, Out theo mốc thật; thiếu In hoặc Out thì 0. */
function shiftMs(workDate: LocalDate, shift: ShiftName, inAt: Date | null, outAt: Date | null, shifts: ShiftConfig) {
  if (inAt === null || outAt === null) return 0;
  const from = Math.max(inAt.getTime(), shiftStart(workDate, shift, shifts).getTime());
  return Math.max(0, outAt.getTime() - from);
}

/** Giờ làm: tổng hai ca, cả ngày tối đa 8 giờ, giờ thập phân làm tròn 2 chữ số. Không có bản ghi thì 0. */
export function workedHours(workDate: LocalDate, r: WorkedPunches | null, shifts: ShiftConfig): number {
  if (r === null) return 0;
  const ms =
    shiftMs(workDate, 'MORNING', r.inMorning, r.outMorning, shifts) +
    shiftMs(workDate, 'AFTERNOON', r.inAfternoon, r.outAfternoon, shifts);
  return Math.round(Math.min(ms, MAX_DAY_MS) / (HOUR_MS / 100)) / 100;
}
