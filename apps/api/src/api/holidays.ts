import type { HolidayDto } from '@hr-portal/contract';
import { holidayWindow } from '../jobs/schedule.js';
import { parseLocalDate } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';

export const BAD_YEAR = 'Year must be in YYYY format, e.g. 2026.';

/** Năm của `?year=`; sai dạng thì `null`. Năm dưới 1000 bị loại vì `Date.UTC` đọc năm 0–99 thành 19xx. */
export function parseYear(raw: string | undefined): number | null {
  if (raw === undefined || !/^\d{4}$/.test(raw)) return null;
  const year = Number(raw);
  return year < 1000 ? null : year;
}

/**
 * Ngày lễ của năm `year`, theo ngày. `editable` từ ngày 1 tháng trước (giờ VN, theo `clock`) trở đi: cùng mốc dưới
 * mà lượt quét lại nghỉ phép và Ngày lễ dùng, nên ngày sửa được nào cũng được tính lại.
 */
export async function holidayList(deps: Pick<SiteDeps, 'holidays' | 'clock'>, year: number): Promise<HolidayDto[]> {
  const from = holidayWindow(deps.clock.now()).from;
  const holidays = await deps.holidays.listInRange(parseLocalDate(`${year}-01-01`), parseLocalDate(`${year}-12-31`));
  return holidays
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map((h) => ({ date: h.date, name: h.name, editable: h.date >= from }));
}
