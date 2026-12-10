import type { OverviewTrendDto } from '@hr-portal/contract';
import { adminDailyData } from '../reports/daily/admin.js';
import { headDailyData } from '../reports/daily/head.js';
import { LABELS } from '../reports/labels.js';
import { rateFigure, type RatePeriod } from '../reports/metrics/charts.js';
import { formatDate } from '../shared/format.js';
import type { LocalDate } from '../shared/time.js';
import type { OverviewContext } from './context.js';

/** Figure như ô tỷ lệ của báo cáo ngày: giá trị hôm nay, sparkline 5 ngày, vạch so hôm trước. */
const figure = (trend: RatePeriod<LocalDate>[]) => rateFigure(trend, formatDate, LABELS.charts.prevDay);

/**
 * Khối "5-day trend": đúng xu hướng báo cáo ngày hôm nay dựng (`adminDailyData`, `headDailyData`), nên không có quy tắc
 * đếm riêng. Head chỉ có On-time của Unit mình, như báo cáo ngày Head.
 */
export function trendBlock(c: OverviewContext): OverviewTrendDto {
  if (c.audience.role === 'Head') return { onTime: figure(headDailyData(c.input, c.today).onTimeTrend) };
  const d = adminDailyData(c.input, c.today);
  return {
    onTime: figure(d.onTimeTrend),
    attendance: { figure: figure(d.attendanceTrend), openShifts: d.attendance.openShifts },
  };
}
