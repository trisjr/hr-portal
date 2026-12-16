import type { LeaveType } from '../../shared/model/leave.js';
import { isProxyPunchLog, type AdjustmentLog } from '../../shared/model/adjustment-log.js';
import { isOpenRequest, type HrRequest } from '../../shared/model/request.js';
import { datasetCalendar } from '../dataset-loader.js';
import type { ReportDataset } from '../../shared/ports/reports.js';
import { addDays, localDateOf, type IsoWeek, type LocalDate } from '../../shared/time.js';
import { buildFacts, type DayFact } from '../facts.js';
import type { ReportInput, WeeklyInput } from '../input.js';
import { LABELS } from '../labels.js';
import type { Period } from '../metrics/charts.js';
import { EXPLANATION_TYPES } from '../metrics/pending.js';
import { scopeFacts } from '../scope.js';
import { isoWeekDates, mondayOf, previousWeek } from '../weeks.js';

/** Thứ 2 đến thứ 6 của tuần cộng Ngày làm thay, tới hết ngày VN của `now` (không báo cáo ngày chưa tới). */
export function reportDates(dataset: ReportDataset, week: IsoWeek, now: Date): LocalDate[] {
  const today = localDateOf(now);
  return isoWeekDates(week, datasetCalendar(dataset)).filter((d) => d <= today);
}

/** Như `reportDates` nhưng các ngày sau ngày VN của `now`: chỉ để giữ chỗ cột, không tính gì. */
export function upcomingDates(dataset: ReportDataset, week: IsoWeek, now: Date): LocalDate[] {
  const today = localDateOf(now);
  return isoWeekDates(week, datasetCalendar(dataset)).filter((d) => d > today);
}

/** Fact của mọi người chấm công cho các ngày đã tới của một tuần. */
export function weekFacts(input: ReportInput, week: IsoWeek): DayFact[] {
  const { dataset, ctx, rules, shifts } = input;
  return buildFacts({ dataset, dates: reportDates(dataset, week, ctx.now), ctx, rules, shifts });
}

/**
 * Fact còn trong hạn của 3 tuần (cũ trước, tuần đang báo cáo ở cuối), đã lọc theo phạm vi người nhận.
 * Dataset đã phủ 2 tuần trước (`window.ts`).
 */
export function weekPeriods(input: WeeklyInput, week: IsoWeek): Period<IsoWeek>[] {
  const weekBefore = previousWeek(week);
  return [previousWeek(weekBefore), weekBefore, week].map((at) => ({
    at,
    facts: scopeFacts(input.audience, weekFacts(input, at)).filter((f) => f.eligible),
  }));
}

/** Số ngày nghỉ theo loại: số ca nhân 0.5. */
export function leaveDays(facts: DayFact[]): Record<LeaveType, number> {
  const shifts = { P: 0, 'Ô': 0, KL: 0 };
  for (const f of facts) {
    if (!f.eligible) continue;
    for (const s of f.shifts) {
      if (s.status === 'P') shifts.P += 1;
      else if (s.status === 'Ô') shifts['Ô'] += 1;
      else if (s.status === 'KL') shifts.KL += 1;
    }
  }
  return { P: shifts.P * 0.5, 'Ô': shifts['Ô'] * 0.5, KL: shifts.KL * 0.5 };
}

export interface AuditCounts {
  approved: number;
  rejected: number;
  pending: number;
}

export function auditCounts(requests: HrRequest[]): AuditCounts {
  const explanations = requests.filter((r) => EXPLANATION_TYPES.includes(r.type));
  return {
    approved: explanations.filter((r) => r.status === 'ACCEPTED').length,
    rejected: explanations.filter((r) => r.status === 'REJECTED').length,
    pending: explanations.filter((r) => isOpenRequest(r.status)).length,
  };
}

/** Log chấm hộ trong tuần, theo ngày VN của `at`; bỏ dòng Xóa mốc. */
export function proxyLogsOf(logs: AdjustmentLog[], week: IsoWeek, now: Date): AdjustmentLog[] {
  const monday = mondayOf(week);
  const lastDay = addDays(monday, 6);
  const today = localDateOf(now);
  return logs.filter((l) => {
    const day = localDateOf(l.at);
    return isProxyPunchLog(l) && day >= monday && day <= lastDay && day <= today;
  });
}

export function shiftWord(shift: 'MORNING' | 'AFTERNOON'): string {
  return shift === 'MORNING' ? LABELS.common.morning : LABELS.common.afternoon;
}
