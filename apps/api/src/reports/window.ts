import { addDays, localDateOf, type IsoWeek, type LocalDate } from '../shared/time.js';
import { firstDayOf, firstOfPreviousMonth, lastDayOf, mondayOf, type MonthRef } from './weeks.js';

export interface DateWindow {
  from: LocalDate;
  to: LocalDate;
}

/**
 * Báo cáo ngày: từ đầu tháng trước (đơn chờ từ ngày cũ) tới `date + 31` (ngày lễ).
 */
export function dailyWindow(date: LocalDate): DateWindow {
  return { from: firstOfPreviousMonth(date), to: addDays(date, 31) };
}

/** Báo cáo tuần: phủ tuần đó và 2 tuần liền trước, cộng ngày lễ tới chủ nhật + 31. */
export function weeklyWindow(week: IsoWeek): DateWindow {
  const monday = mondayOf(week);
  const friday = addDays(monday, 4);
  const from = [addDays(monday, -14), firstOfPreviousMonth(friday)].sort()[0]!;
  return { from, to: addDays(friday, 2 + 31) };
}

/**
 * Xuất tháng: từ đầu tháng tới sau cuối tháng 31 ngày (log duyệt muộn, ngày lễ),
 * hoặc tới hôm nay nếu hôm nay muộn hơn.
 */
export function monthlyWindow(month: MonthRef, now: Date): DateWindow {
  const end = addDays(lastDayOf(month), 31);
  const today = localDateOf(now);
  return { from: firstDayOf(month), to: end > today ? end : today };
}
