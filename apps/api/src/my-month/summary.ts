import type { MyMonthSummaryDto } from '@hr-portal/contract';
import { weekRequestsOf } from '../bot/assess-late.js';
import { minutesToNextDeduction } from '../domain/deduction.js';
import { weeklyGraceOf } from '../domain/grace.js';
import { firstDayOf, firstOfMonth } from '../reports/weeks.js';
import { localDateOf } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';
import type { MyMonthContext } from './context.js';

/**
 * Ân hạn của tuần chứa hôm nay, chỉ khi đang xem tháng này. Đọc đơn riêng vì tuần đó có thể bắt đầu từ tháng trước, ngoài
 * `c.dataset`.
 */
async function weeklyGrace(deps: SiteDeps, c: MyMonthContext): Promise<MyMonthSummaryDto['weeklyGrace']> {
  const today = localDateOf(c.now);
  if (firstDayOf(c.month) !== firstOfMonth(today)) return null;
  return weeklyGraceOf(await weekRequestsOf(deps, c.employee.personnelId, today), today);
}

/** Tóm tắt tháng: số của tháng chép từ dòng của người xem trong bảng công, không cộng lại. */
export async function summaryBlock(deps: SiteDeps, c: MyMonthContext): Promise<MyMonthSummaryDto | null> {
  const row = c.timesheet.summary[0];
  if (row === undefined) return null;
  return {
    workdays: { X: row.x, P: row.p, 'Ô': row.sick, KL: row.kl, L: row.l, Ro: row.ro },
    pendingShifts: c.timesheet.pendingShifts.length,
    monthlyShortfall: row.shortfallMinutes,
    monthlyDeduction: row.deduction,
    minutesToNextDeduction: c.closed ? null : minutesToNextDeduction(row.shortfallMinutes),
    weeklyGrace: await weeklyGrace(deps, c),
  };
}
