import type { OverviewDto } from '@hr-portal/contract';
import { headDailyData, type HeadDailyData } from '../reports/daily/head.js';
import { dailyWindow } from '../reports/index.js';
import type { ReportInput } from '../reports/input.js';
import { datasetCalendar } from '../reports/dataset-loader.js';
import { localDateOf, type LocalDate } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';
import { audienceFor } from '../site/reports.js';
import type { Viewer } from '../site/viewer.js';
import { awaitingDecisionBlock } from './awaiting-decision.js';
import type { OverviewContext } from './context.js';
import { healthBlock } from './health.js';
import { noLogworkBlock } from './no-logwork.js';
import { repeatViolatorsBlock } from './repeat-violators.js';
import { rightNowBlock } from './right-now.js';
import { trendBlock } from './trend.js';
import { unitComparisonBlock } from './unit-comparison.js';

/**
 * Trang Overview của hôm nay theo giờ VN; `null` khi người xem không được xem báo cáo (cùng quy tắc `audienceFor`).
 * Mỗi khối dựng ở module riêng từ cùng một `OverviewContext`; thêm khối là thêm một trường ở đây.
 */
export async function loadOverview(deps: SiteDeps, viewer: Viewer): Promise<OverviewDto | null> {
  const audience = audienceFor(viewer);
  if (audience === null) return null;
  const now = deps.clock.now();
  const today = localDateOf(now);
  const window = dailyWindow(today);
  const input: ReportInput = {
    audience,
    dataset: await deps.loader.load(window.from, window.to),
    ctx: { now, goLiveDate: deps.config.goLiveDate },
    rules: deps.rules,
    shifts: deps.config.shifts,
  };
  const calendar = datasetCalendar(input.dataset);
  const isWorkingDay = (date: LocalDate) => input.rules.isWorkingDay(date, calendar);
  let headDaily: HeadDailyData | undefined;
  const c: OverviewContext = {
    deps,
    viewer,
    input,
    today,
    isWorkingDay,
    workingDay: isWorkingDay(today),
    headDaily: () => (headDaily ??= headDailyData(input, today)),
  };
  return {
    date: today,
    generatedAt: now.toISOString(),
    unit: audience.role === 'Head' ? audience.unit.name : null,
    rightNow: rightNowBlock(c),
    awaitingDecision: await awaitingDecisionBlock(c),
    health: healthBlock(c),
    trend: trendBlock(c),
    unitComparison: unitComparisonBlock(c),
    repeatViolators: repeatViolatorsBlock(c),
    noLogwork: noLogworkBlock(c),
  };
}
