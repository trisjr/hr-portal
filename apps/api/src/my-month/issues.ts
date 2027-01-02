import type { AttendanceIssueDto, AttendanceIssueGroupDto } from '@hr-portal/contract';
import { punchClosesAt } from '../domain/shift.js';
import { monthClosesAt, monthOf, openRange } from '../jobs/schedule.js';
import { datasetCalendar } from '../reports/dataset-loader.js';
import { buildFacts, type DayFact, type ShiftFact } from '../reports/facts.js';
import { isMissingEntry } from '../reports/metrics/day-status.js';
import type { PunchSlot, ShiftName } from '../shared/model/attendance.js';
import type { Employee } from '../shared/model/employee.js';
import { isOpenRequest } from '../shared/model/request.js';
import type { ShiftConfig } from '../shared/ports/attendance-rules.js';
import { addDays, localDateOf, type LocalDate } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';

const SLOTS: Record<ShiftName, { in: PunchSlot; out: PunchSlot }> = {
  MORNING: { in: 'inMorning', out: 'outMorning' },
  AFTERNOON: { in: 'inAfternoon', out: 'outAfternoon' },
};

/** Điểm của một ca, `null` khi không có: ca vắng Admin chưa quyết, không thì ca thiếu mốc. */
function shiftIssue(f: DayFact, s: ShiftFact, now: Date, shifts: ShiftConfig): AttendanceIssueDto | null {
  const { date } = f;
  const { shift } = s;
  // `absenceCovered` bỏ các đơn còn mở mà ca đã thành nghỉ phép hay Ngày lễ.
  if (s.absenceCovered && f.requests.some((r) => r.type === 'ABSENT_SHIFT' && r.shift === shift && isOpenRequest(r.status))) {
    const closesAt = punchClosesAt(date, shift === 'MORNING' ? 'IN_MORNING' : 'IN_AFTERNOON', shifts);
    return { kind: 'absentShift', date, shift, checkInClosesAt: now < closesAt ? closesAt.toISOString() : null };
  }
  if (!isMissingEntry(s)) return null;
  const slots = SLOTS[shift];
  return { kind: 'missingEntry', date, shift, slots: [...(s.hasIn ? [] : [slots.in]), ...(s.hasOut ? [] : [slots.out])] };
}

/**
 * Điểm cần xử lý của `employee` lúc `now`, trong khoảng ngày mà job còn coi là mở (`openRange`): tháng này, cộng tháng
 * trước tới giờ chốt của nó. Mỗi tháng có điểm là một nhóm, tháng chốt sớm hơn trước; trong nhóm ngày mới nhất trước. Tự
 * đọc dữ liệu, nên trang nào cũng gọi được mà không phải dựng trang Công của tôi.
 */
export async function loadAttendanceIssues(deps: SiteDeps, employee: Employee, now: Date): Promise<AttendanceIssueGroupDto[]> {
  const { rules, config } = deps;
  const { goLiveDate, shifts } = config;
  const { from, to } = openRange(now, goLiveDate);
  const [records, leaves, holidays, swapWorkdays, requests] = await Promise.all([
    deps.attendance.listInRange(from, to, employee.personnelId),
    deps.leaves.listInRange(from, to),
    deps.holidays.listInRange(from, to),
    deps.swapWorkdays.listInRange(from, to),
    deps.requests.listInRange(from, to),
  ]);
  const dates: LocalDate[] = [];
  for (let d = to; d >= from; d = addDays(d, -1)) dates.push(d);
  const dataset = { employees: [employee], records, leaves, holidays, swapWorkdays, requests };
  const calendar = datasetCalendar(dataset);

  const groups = new Map<string, AttendanceIssueGroupDto>();
  for (const f of buildFacts({ dataset, dates, ctx: { now, goLiveDate }, rules, shifts })) {
    const items = f.shifts.flatMap((s) => shiftIssue(f, s, now, shifts) ?? []);
    // Ngày đã thành Ngày lễ, hay thôi là Ngày làm thay, thì đơn còn mở cũng hết tác dụng (ADR 0015).
    if (f.requests.some((r) => r.type === 'NO_LOGWORK' && isOpenRequest(r.status)) && rules.isWorkingDay(f.date, calendar)) {
      items.push({ kind: 'missingLogwork', date: f.date });
    }
    if (items.length === 0) continue;
    const month = f.date.slice(0, 7);
    const group = groups.get(month);
    if (group) group.items.push(...items);
    else groups.set(month, { month, closesAt: monthClosesAt(monthOf(f.date)).toISOString(), items });
  }
  return [...groups.values()].reverse();
}

/**
 * Khối Điểm cần xử lý của trang tháng `month` (`YYYY-MM`) chưa chốt. Trang tháng này kèm cả nhóm của tháng trước, để ngày 1
 * vẫn thấy việc phải xong trước 10:30.
 */
export async function issuesBlock(deps: SiteDeps, employee: Employee, month: string, now: Date): Promise<AttendanceIssueGroupDto[]> {
  const groups = await loadAttendanceIssues(deps, employee, now);
  return month === localDateOf(now).slice(0, 7) ? groups : groups.filter((g) => g.month === month);
}
