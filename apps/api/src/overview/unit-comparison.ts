import type { OverviewUnitComparisonDto, OverviewUnitRateDto } from '@hr-portal/contract';
import { formatPercent } from '../reports/format.js';
import { rankUnits } from '../reports/metrics/ranking.js';
import type { RateValue } from '../reports/metrics/rates.js';
import { weekFacts } from '../reports/weekly/common.js';
import { isoWeekOf } from '../shared/time.js';
import type { OverviewContext } from './context.js';

const rateOf = (r: RateValue): OverviewUnitRateDto => ({ value: r.value, display: formatPercent(r.value) });

/**
 * Khối "Unit comparison" (Admin, CEO, owner): `rankUnits` của báo cáo tuần trên fact từ Thứ 2 tới hôm nay. Dataset của
 * `dailyWindow` bắt đầu từ đầu tháng trước nên luôn phủ Thứ 2 của tuần này. Head không có khối này.
 */
export function unitComparisonBlock(c: OverviewContext): OverviewUnitComparisonDto | undefined {
  if (c.input.audience.role === 'Head') return undefined;
  const facts = weekFacts(c.input, isoWeekOf(c.today)).filter((f) => f.eligible);
  return {
    units: rankUnits(facts, c.input.dataset.employees, new Map()).map((r) => ({
      unit: r.unit.name,
      attendance: rateOf(r.attendance),
      onTime: rateOf(r.onTime),
    })),
  };
}
