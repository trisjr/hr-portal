import type { WorkedPunches } from '../shared/ports/attendance-rules.js';

const HOUR_MS = 3_600_000;
const MAX_SHIFT_MS = 4 * HOUR_MS;

/** Giờ của một ca theo mốc thật, không cắt theo khung ca, tối đa 4 giờ; thiếu In hoặc Out thì 0. */
const shiftMs = (inAt: Date | null, outAt: Date | null) =>
  inAt === null || outAt === null ? 0 : Math.min(outAt.getTime() - inAt.getTime(), MAX_SHIFT_MS);

/** Giờ làm: tổng hai ca (mỗi ca tối đa 4 giờ nên ngày tối đa 8 giờ), giờ thập phân làm tròn 2 chữ số. Không có bản ghi thì 0. */
export function workedHours(r: WorkedPunches | null): number {
  if (r === null) return 0;
  const ms = shiftMs(r.inMorning, r.outMorning) + shiftMs(r.inAfternoon, r.outAfternoon);
  return Math.round(ms / (HOUR_MS / 100)) / 100;
}
