// Xóa Thiết bị bấm sau 3 tháng (ADR 0007, issue #136).
import type { AttendanceRecord } from '../shared/model/attendance.js';
import { addDays, localDateOf, parseLocalDate, type LocalDate } from '../shared/time.js';
import { lastDayOf } from './schedule.js';
import type { JobContext } from './types.js';

/** Số tháng giữ Thiết bị bấm, tính theo ngày làm việc. */
export const DEVICE_RETENTION_MONTHS = 3;

/** Ngày làm việc sớm nhất còn giữ thiết bị bấm vào ngày `today`; ngày cuối tháng thiếu thì lấy ngày cuối tháng đó. */
export function deviceKeptFrom(today: LocalDate): LocalDate {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  const index = y * 12 + (m - 1) - DEVICE_RETENTION_MONTHS;
  const month = { year: Math.floor(index / 12), month: (index % 12) + 1 };
  const day = Math.min(d, Number(lastDayOf(month).slice(8)));
  return parseLocalDate(`${month.year}-${String(month.month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
}

const hasDevice = (r: AttendanceRecord) => Object.values(r.punchOrigins).some((o) => o.device !== null);

/** Bỏ thiết bị bấm của mọi mốc, giữ nguồn mốc (`self` + `device: null` là đã hết hạn lưu). */
function withoutDevices(r: AttendanceRecord): AttendanceRecord {
  const punchOrigins = Object.fromEntries(
    Object.entries(r.punchOrigins).map(([slot, o]) => [slot, { trigger: o.trigger, device: null }]),
  ) as AttendanceRecord['punchOrigins'];
  return { ...r, punchOrigins };
}

/**
 * Xóa thiết bị bấm của mọi bản ghi có ngày làm việc đã qua 3 tháng tính tới `now` (giờ VN). Idempotent: bản ghi
 * không còn thiết bị bấm thì không ghi.
 */
export async function eraseExpiredDevices(ctx: JobContext, now: Date): Promise<void> {
  const keptFrom = deviceKeptFrom(localDateOf(now));
  const { goLiveDate } = ctx.config;
  if (keptFrom <= goLiveDate) return;
  const expired = (await ctx.attendance.listInRange(goLiveDate, addDays(keptFrom, -1))).filter(hasDevice);
  for (const r of expired) {
    await ctx.attendance.mutate(r.recordId, (current) => withoutDevices(current ?? r));
  }
  if (expired.length > 0) ctx.logger.info('Đã xóa thiết bị bấm quá 3 tháng', { records: expired.length, keptFrom });
}
