import type { OverviewDto } from '@hr-portal/contract';
import { headDailyData } from '../reports/daily/head.js';
import { instantAt, parseLocalTime } from '../shared/time.js';
import type { OverviewContext } from './context.js';

/** Từ giờ này Head thấy ai chưa logwork, còn đủ thời gian nhắc trước khi thành ngày thiếu logwork lúc cuối ngày. */
const NO_LOGWORK_FROM = parseLocalTime('15:00');

/**
 * Khối "No logwork yet" (chỉ Head, từ 15:00): đúng danh sách "Without Logwork" của báo cáo ngày Head, tức người của Unit
 * phải logwork, có ca phải làm hôm nay mà chưa có dòng logwork nào. Vai khác, ngày không làm việc và trước 15:00 không
 * có khối.
 */
export function noLogworkBlock(c: OverviewContext): OverviewDto['noLogwork'] {
  const { input, today, now } = c;
  if (c.audience.role !== 'Head') return undefined;
  // Ngày không làm việc không ai phải logwork; `headDailyData` của ngày đó lại lấy fact của ngày làm việc liền trước.
  if (!input.rules.isWorkingDay(today, input.dataset.holidays.map((h) => h.date))) return undefined;
  if (now < instantAt(today, NO_LOGWORK_FROM)) return undefined;
  return headDailyData(input, today).noLogwork.map((p) => ({ personnelId: p.personnelId, fullName: p.fullName }));
}
