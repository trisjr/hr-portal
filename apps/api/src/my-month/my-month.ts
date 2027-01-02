import type { MyMonthDto } from '@hr-portal/contract';
import { buildMonthRows } from '../export/month-rows.js';
import { monthClosesAt } from '../jobs/schedule.js';
import { buildFacts } from '../reports/facts.js';
import { daysOfMonth, type MonthRef } from '../reports/weeks.js';
import { monthlyWindow } from '../reports/window.js';
import type { Employee } from '../shared/model/employee.js';
import type { SiteDeps } from '../site/deps.js';
import type { Viewer } from '../site/viewer.js';
import type { MyMonthContext } from './context.js';
import { daysBlock } from './days.js';
import { issuesBlock } from './issues.js';
import { summaryBlock } from './summary.js';

const pad = (n: number) => String(n).padStart(2, '0');

/** Người có trang Công của tôi: có hồ sơ nhân viên và phải chấm công, bất kể vai. */
export function canSeeMyMonth(viewer: Viewer): viewer is Viewer & { employee: Employee } {
  return viewer.employee?.attendanceRequired === true;
}

/**
 * Trang Công của tôi của `employee` trong `month`. Mỗi khối dựng ở module riêng từ cùng một `MyMonthContext`; thêm khối là
 * thêm một trường ở đây. Riêng Điểm cần xử lý tự đọc dữ liệu: khoảng ngày của nó không phải `month`, và Today dùng chung.
 */
export async function loadMyMonth(deps: SiteDeps, employee: Employee, month: MonthRef): Promise<MyMonthDto> {
  const now = deps.clock.now();
  const { goLiveDate, shifts } = deps.config;
  const { rules } = deps;
  const window = monthlyWindow(month, now);
  const dataset = { ...(await deps.loader.load(window.from, window.to)), employees: [employee] };
  const closesAt = monthClosesAt(month);
  const closed = now >= closesAt;
  const c: MyMonthContext = {
    employee,
    month,
    now,
    closed,
    dataset,
    timesheet: buildMonthRows({ dataset, month, now, rules, shifts, goLiveDate }),
    facts: buildFacts({ dataset, dates: daysOfMonth(month), ctx: { now, goLiveDate }, rules, shifts }),
  };
  const key = `${month.year}-${pad(month.month)}`;
  return {
    month: key,
    firstMonth: (employee.startDate > goLiveDate ? employee.startDate : goLiveDate).slice(0, 7),
    closesAt: closesAt.toISOString(),
    closed,
    summary: await summaryBlock(deps, c),
    issues: closed ? undefined : await issuesBlock(deps, employee, key, now),
    days: daysBlock(c),
  };
}
