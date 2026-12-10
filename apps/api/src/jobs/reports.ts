// Thông báo báo cáo ngày và tuần lúc 18:00 (issue #39). Báo cáo dựng lại mỗi lần mở trang trên site nên ở đây chỉ
// chọn người nhận và vai xem báo cáo.
import type { LocalDate } from '../shared/time.js';
import { reportTargets } from './recipients.js';
import type { SendItem } from './send.js';
import type { JobContext } from './types.js';

/** Thông báo báo cáo của ngày `date`, mỗi kỳ trong `periods`, tới mọi người của `reportTargets`. */
export async function reportItems(ctx: JobContext, date: LocalDate, periods: ('DAILY' | 'WEEKLY')[]): Promise<SendItem[]> {
  if (periods.length === 0) return [];
  const recipients = reportTargets(await ctx.employees.list(), ctx.config.ownerEmail);
  return periods.flatMap((period) =>
    recipients.map(({ target, audience }): SendItem => ({
      target,
      intent: { kind: 'REPORT', workDate: date, period, audience },
    })),
  );
}
