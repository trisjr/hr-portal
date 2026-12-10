import type { OverviewRepeatViolatorDto } from '@hr-portal/contract';
import { repeatViolators } from '../reports/metrics/violations.js';
import { scopeFacts } from '../reports/scope.js';
import { weekFacts } from '../reports/weekly/common.js';
import { isoWeekOf } from '../shared/time.js';
import type { OverviewContext } from './context.js';

const byName = (a: { fullName: string }, b: { fullName: string }) => a.fullName.localeCompare(b.fullName, 'vi');

/**
 * Khối Người vi phạm lặp lại: fact của tuần này tới hôm nay như báo cáo tuần (`weekPeriods`), qua `repeatViolators`, sắp
 * như `violatorRanking` (nhiều vi phạm trước, rồi theo tên). Dataset của báo cáo ngày đã phủ từ đầu tháng trước.
 */
export function repeatViolatorsBlock(c: OverviewContext): OverviewRepeatViolatorDto[] {
  const facts = scopeFacts(c.audience, weekFacts(c.input, isoWeekOf(c.today))).filter((f) => f.eligible);
  return repeatViolators(facts)
    .sort((a, b) => b.count - a.count || byName(a, b))
    .map((v) => ({ personnelId: v.personnelId, fullName: v.fullName, count: v.count }));
}
