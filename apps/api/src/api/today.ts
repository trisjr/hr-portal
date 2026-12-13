import { punchCardOf, type PunchCard } from '../bot/punch-card.js';
import { punchWindow, type PunchWindow } from '../bot/windows.js';
import type { View } from '../bot/view.js';
import { isScheduled, leaveFor } from '../jobs/recipients.js';
import { recordIdOf, type ShiftName } from '../shared/model/attendance.js';
import type { Employee } from '../shared/model/employee.js';
import type { LeaveType } from '../shared/model/leave.js';
import type { HrRequest } from '../shared/model/request.js';
import { workCalendar } from '../shared/calendar.js';
import { absentAt } from '../shared/shift-times.js';
import { localDateOf } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';
import { pendingForViewer } from '../site/pending.js';

/** Nguồn mốc của bản ghi hôm nay; chấm hộ chỉ biết theo ngày vì `sourceAudit` là tập theo bản ghi. */
export interface TodaySources {
  hasProxyPunch: boolean;
}

/** Lý do cả ngày không có thẻ chấm công; `null` là ngày làm việc bình thường hoặc người đó không phải chấm công hôm nay. */
export type DayOff = { kind: 'holiday'; name: string } | { kind: 'weekend' } | { kind: 'leave'; type: LeaveType } | null;

const SHIFTS: ShiftName[] = ['MORNING', 'AFTERNOON'];

/**
 * Các thẻ chấm công hôm nay, lý do ngày hoặc ca không có thẻ, nguồn mốc hôm nay, đơn chờ `employee` duyệt tại `now`
 * (đơn nộp sớm nhất trước, kèm tên người nộp, rơi về mã nhân viên nếu không tìm thấy) và lần tới trang đổi theo giờ.
 */
export async function todayPage(
  deps: SiteDeps,
  employee: Employee,
  now: Date,
): Promise<{
  punches: View[];
  dayOff: DayOff;
  shiftsOnLeave: { shift: ShiftName; type: LeaveType }[];
  pending: { request: HrRequest; requesterName: string }[];
  sources: TodaySources;
  nextChangeAt: Date | null;
}> {
  const today = localDateOf(now);
  const { goLiveDate } = deps.config;
  const [holidays, swapWorkdays, leaves, requests, own, pending] = await Promise.all([
    deps.holidays.listInRange(today, today),
    deps.swapWorkdays.listInRange(today, today),
    deps.leaves.listInRange(today, today),
    deps.requests.listInRange(today, today),
    deps.attendance.get(recordIdOf(today, employee.personnelId)),
    pendingForViewer(deps, employee, today),
  ]);
  const pid = employee.personnelId;
  const calendar = workCalendar(
    holidays.map((h) => h.date),
    swapWorkdays.map((s) => s.date),
  );

  // Ngày lễ thắng nghỉ phép; cuối tuần là ngày không làm việc mà không phải ngày lễ.
  const scheduled = isScheduled(employee, today, goLiveDate);
  const workingDay = deps.rules.isWorkingDay(today, calendar);
  const holiday = holidays.find((h) => h.date === today);
  // Vắng không phép không phải nghỉ, nên người đó vẫn có thẻ chấm công (mốc In luôn thắng).
  const leaveTypeOn = (shift: ShiftName) => leaveFor(leaves, requests, pid, today, shift)?.type;
  const morning = leaveFor(leaves, requests, pid, today, 'MORNING');
  const fullDayType = morning?.half === 'FULL_DAY' ? morning.type : undefined;
  const dayOff: DayOff = !scheduled
    ? null
    : holiday !== undefined
      ? { kind: 'holiday', name: holiday.name }
      : !workingDay
        ? { kind: 'weekend' }
        : fullDayType !== undefined
          ? { kind: 'leave', type: fullDayType }
          : null;
  // Không còn nghỉ cả ngày nên đơn nghỉ phủ ca nào cũng là đơn nửa ngày của đúng ca đó.
  const shiftsOnLeave =
    scheduled && dayOff === null
      ? SHIFTS.flatMap((shift) => {
          const type = leaveTypeOn(shift);
          return type === undefined ? [] : [{ shift, type }];
        })
      : [];

  const cards: PunchCard[] = [];
  if (scheduled && workingDay) {
    for (const shift of SHIFTS) {
      if (leaveTypeOn(shift) !== undefined) continue;
      cards.push(await punchCardOf(deps, { personnelId: pid, card: 'CHECK_IN', workDate: today, shift, now }));
      cards.push(await punchCardOf(deps, { personnelId: pid, card: 'CHECK_OUT', workDate: today, shift, now }));
    }
  }

  pending.sort(
    (a, b) => a.request.createdAt.getTime() - b.request.createdAt.getTime() || a.request.requestId.localeCompare(b.request.requestId),
  );
  const sources: TodaySources = { hasProxyPunch: own?.sourceAudit.includes('ADMIN_PROXY') ?? false };
  return { punches: cards.map((c) => c.view), dayOff, shiftsOnLeave, pending, sources, nextChangeAt: nextChangeOf(cards, now) };
}

/**
 * Lần tới trang Today đổi theo giờ: giờ đổi tiếp theo của từng thẻ, và lúc ca chưa Check-in thành ca vắng (giờ của job
 * ca vắng). `null` khi không còn gì đổi hôm nay, kể cả ngày không có thẻ nào. Luôn sau `now` để web không tải lại liên tục.
 */
function nextChangeOf(cards: PunchCard[], now: Date): Date | null {
  const times: Date[] = [];
  for (const { view: v, nextChangeAt } of cards) {
    if (nextChangeAt !== null) times.push(nextChangeAt);
    if (v.kind === 'checkIn' && v.view.state.kind !== 'done') times.push(absentAt(v.view.workDate, v.view.shift));
  }
  const future = times.filter((t) => t > now).sort((a, b) => a.getTime() - b.getTime());
  return future[0] ?? null;
}

/**
 * Giờ mở của thẻ chấm công chưa mở, `null` nếu thẻ không phải check-in/check-out `open` hoặc đã tới giờ.
 * `punchCardOf` coi mọi lúc trước `end` là `open`, nên khung chưa mở phải tách ra ở đây (spec mục 6.2).
 */
export function punchOpensAt(deps: SiteDeps, v: View, now: Date): Date | null {
  if ((v.kind !== 'checkIn' && v.kind !== 'checkOut') || v.view.state.kind !== 'open') return null;
  const w = openWindowOf(deps, v);
  return w !== null && now < w.start ? w.start : null;
}

/**
 * Khung của thẻ check-in/check-out còn `open` (chưa mở hoặc đang mở) hoặc Check-out `early` (Out sớm trước khung);
 * thẻ khác hoặc đã xong, hết hạn thì `null`.
 */
function openWindowOf(deps: SiteDeps, v: View): PunchWindow | null {
  if ((v.kind !== 'checkIn' && v.kind !== 'checkOut') || (v.view.state.kind !== 'open' && v.view.state.kind !== 'early')) return null;
  const card = v.kind === 'checkIn' ? 'CHECK_IN' : 'CHECK_OUT';
  return punchWindow(v.view.workDate, card, v.view.shift, deps.config.shifts);
}
