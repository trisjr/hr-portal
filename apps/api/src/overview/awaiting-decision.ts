import type { OverviewAwaitingDecisionDto, OverviewPendingCountDto } from '@hr-portal/contract';
import { firstDayOf, firstOfMonth, lastDayOf, monthClosesAt, monthLabel, monthOf, openRange, previousMonthOf } from '../jobs/schedule.js';
import type { MonthRef } from '../jobs/types.js';
import { hasAdminRights } from '../shared/model/employee.js';
import { isOpenRequest, type HrRequest, type RequestType } from '../shared/model/request.js';
import { addDays } from '../shared/time.js';
import { pendingForViewer } from '../site/pending.js';
import type { OverviewContext } from './context.js';

/**
 * Việc còn mở người xem thấy ở trang Approvals (`pendingForViewer`). Owner không có hồ sơ không quyết được gì nên trang
 * Approvals của họ rỗng; Overview vẫn cho họ thấy hàng chờ: mọi việc còn mở trong cùng khoảng ngày, không có việc nào
 * của chính họ để loại.
 */
async function openItems(c: OverviewContext): Promise<HrRequest[]> {
  const { deps, viewer, today } = c;
  const e = viewer.employee;
  if (e !== null && hasAdminRights(e.role)) return (await pendingForViewer(deps, e, today)).map((p) => p.request);
  const all = await deps.requests.listInRange(deps.config.goLiveDate, today);
  return all.filter((r) => isOpenRequest(r.status) && r.personnelId !== e?.personnelId);
}

function countOf(items: HrRequest[], type: RequestType): OverviewPendingCountDto {
  const dates = items.filter((r) => r.type === type).map((r) => r.workDate).sort();
  return dates.length === 0 ? { count: 0 } : { count: dates.length, oldestWorkDate: dates[0]! };
}

/**
 * Tháng sắp chốt công lúc `now`: tháng trước khi chưa tới giờ chốt của nó (`openRange` còn phủ tháng trước); tháng này
 * từ ngày làm việc cuối tháng (theo lịch ngày làm việc của job: cuối tuần, Ngày lễ); `null` ngoài khung đó.
 */
function closingMonth(c: OverviewContext): MonthRef | null {
  const { deps, input, today, now } = c;
  if (openRange(now, deps.config.goLiveDate).from < firstOfMonth(today)) return previousMonthOf(today);
  const month = monthOf(today);
  const holidays = input.dataset.holidays.map((h) => h.date);
  let lastWorkingDay = lastDayOf(month);
  while (!input.rules.isWorkingDay(lastWorkingDay, holidays)) lastWorkingDay = addDays(lastWorkingDay, -1);
  return today >= lastWorkingDay ? month : null;
}

/**
 * Dòng chốt công: ca vắng, ngày thiếu logwork của tháng sắp chốt còn chưa quyết trong cả công ty, kể cả việc của chính
 * người xem (mọi việc đó thành "Chờ" trong bảng công nháp); không có gì thì không có dòng.
 */
async function monthCloseLine(c: OverviewContext): Promise<OverviewAwaitingDecisionDto['monthClose']> {
  const month = closingMonth(c);
  if (month === null) return undefined;
  const open = (await c.deps.requests.listInRange(firstDayOf(month), lastDayOf(month))).filter((r) => isOpenRequest(r.status));
  const ofType = (type: RequestType) => open.filter((r) => r.type === type).length;
  const absentShifts = ofType('ABSENT_SHIFT');
  const missingLogwork = ofType('NO_LOGWORK');
  if (absentShifts + missingLogwork === 0) return undefined;
  return { month: monthLabel(month), closesAt: monthClosesAt(month).toISOString(), absentShifts, missingLogwork };
}

/** Khối "Awaiting decision": chỉ vai Admin (Admin, CEO, owner); Head không có. */
export async function awaitingDecisionBlock(c: OverviewContext): Promise<OverviewAwaitingDecisionDto | undefined> {
  if (c.audience.role !== 'Admin') return undefined;
  const items = await openItems(c);
  return {
    lateGrace: countOf(items, 'LATE_GRACE'),
    absentShifts: countOf(items, 'ABSENT_SHIFT'),
    missingLogwork: countOf(items, 'NO_LOGWORK'),
    monthClose: await monthCloseLine(c),
  };
}
